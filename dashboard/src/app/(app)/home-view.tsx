'use client';

import { useQuery } from '@tanstack/react-query';
import { UserRound } from 'lucide-react';
import Link from 'next/link';
import { CountTiles } from '@/components/count-tiles';
import { onOurServer, useDataSource, useJobsApi, type DataSource } from '@/components/data-source';
import { JobRow } from '@/components/job-row';
import { Module } from '@/components/module';
import { MoreWithApp } from '@/components/more-with-app';
import { useCopyOffer } from '@/components/phone-copy-module';
import { NeedsYouBar, type NeedsYouItem } from '@/components/needs-you-bar';
import { PageHeader } from '@/components/page-header';
import { SetupChecklist } from '@/components/setup-checklist';
import { StatusBadge } from '@/components/status-badge';
import { TimeAgo } from '@/components/time-ago';
import { LoadFailed } from '@/components/load-failed';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatWhen } from '@/lib/format';
import type { GatewayApi } from '@/lib/gateway-core';
import { inboxCheckedAt, inboxProblem } from '@/lib/inboxes';
import { dateValue } from '@/lib/job-history';
import { needsText } from '@/lib/profile';
import { browserGateway } from '@/lib/gateway-browser';
import { gatewayKeys } from '@/lib/query-keys';
import { jobCompany, jobTitle } from '@/lib/job-view';
import { hasNoSources, openStep } from '@/lib/setup';
import { setupLinks } from '@/lib/setup-links';
import type { Profile } from '@/schemas/profile.schema';
import type { EmailInbox, Health, Job, JobStatus, Onboarding, Summary } from '@/schemas/gateway.schema';
import { TILES } from './home-tiles';
import { UnwatchedChatRow } from './sources/chat-rows';
import Loading from './loading';

/** Jobs shown in Home's list (New, or the count tile chosen) before "See all". */
const NEW_JOBS_SHOWN = 5;
/** Recent decisions shown in "What your agent did". */
const DECISIONS_SHOWN = 4;
/** At most this many pages are read to fill "What your agent did". */
const MAX_DECISION_CALLS = 5;
/** Suggested chats offered on the first visit, before "See all chats". */
const SUGGESTED_SHOWN = 3;
/** "Since yesterday": the summary line counts what happened in this window. */
const DAY_MS = 24 * 60 * 60 * 1000;

/** The agent's decisions, as opposed to New (undone) and Duplicate (set by the gateway). */
const DECIDED: ReadonlySet<JobStatus> = new Set(['shortlisted', 'applied', 'skipped', 'contacted', 'replied']);

const jobsHref = (status: JobStatus, job?: string, kind: Job['kind'] = 'job'): string => {
  const params = new URLSearchParams();
  // A lead lives on the Opportunities tab: without it /jobs would look for it among jobs.
  if (kind === 'opportunity') params.set('view', 'opportunities');
  // Always named: /jobs with no status opens the shortlist when nothing is new, but a New tile means New.
  params.set('status', status);
  if (job) params.set('job', job);
  const text = params.toString();
  return text ? `/jobs?${text}` : '/jobs';
};

/** By the browser's clock, which is the owner's. */
function greeting(now: Date, name: string | null): string {
  const hour = now.getHours();
  const words = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  return name ? `${words}, ${name}.` : `${words}.`;
}

/** Opens the profile, which belongs to Home and has no tab of its own (Tolu, 23 Dec 2026). */
function ProfileLink() {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Link href="/profile" aria-label="Your profile" className="flex size-11 items-center justify-center rounded-[2px] border border-ink bg-white transition-colors duration-200 ease-out hover:bg-paper">
          <UserRound aria-hidden className="size-5.5" strokeWidth={1.5} />
        </Link>
      </TooltipTrigger>
      <TooltipContent>Your profile</TooltipContent>
    </Tooltip>
  );
}

/** Until the profile is done, once a day: the key has today's date, so putting it off lasts until tomorrow. */
function profileReminder({ missing, needsCheck }: Profile, now: Date): NeedsYouItem {
  const asking = missing.length > 0;
  return {
    key: `profile:${asking ? missing.join('-') : 'check'}:${dateValue(now)}`,
    message: asking ? (
      <>Your profile still needs {needsText(missing)}. Your agent uses {missing.length > 1 ? 'them' : 'it'} to fill in applications.</>
    ) : needsCheck ? (
      <>Your agent filled in your profile. Look through it and say if it&apos;s correct.</>
    ) : null,
    action: { href: '/profile', label: asking ? 'Finish my profile' : 'Check my profile' },
    later: 'Remind me tomorrow',
  };
}

const plural = (count: number, one: string, many = `${one}s`) => `${String(count)} ${count === 1 ? one : many}`;

/** "applied to 2, shortlisted 1 and skipped 5": only the decisions that happened. */
function decisionWords(decided: { shortlisted: number; applied: number; skipped: number }) {
  const parts = [
    decided.applied > 0 ? ['applied to', decided.applied] : null,
    decided.shortlisted > 0 ? ['shortlisted', decided.shortlisted] : null,
    decided.skipped > 0 ? ['skipped', decided.skipped] : null,
  ].filter((part): part is [string, number] => part !== null);
  return parts.map(([verb, count], index) => (
    <span key={verb}>
      {index === 0 ? '' : index === parts.length - 1 ? ' and ' : ', '}
      {verb} <b className="num text-ink">{count}</b>
    </span>
  ));
}

/** What changed since yesterday, in one or two sentences; just the waiting count from an older gateway. */
function SummaryLine({ summary }: { summary: Summary }) {
  const waiting = summary.new > 0 ? <> <b className="num text-ink">{plural(summary.new, 'job')}</b> {summary.new === 1 ? 'is' : 'are'} waiting for your agent.</> : null;
  if (!summary.since) return waiting ? <p>{waiting}</p> : <p>No new jobs are waiting.</p>;
  const { created, decided } = summary.since;
  const decidedCount = decided.applied + decided.shortlisted + decided.skipped;
  return (
    <p>
      {created > 0 ? (
        <>
          <b className="num text-ink">{plural(created, 'new job')}</b> arrived in the last 24 hours.
        </>
      ) : (
        'No new jobs in the last 24 hours.'
      )}
      {waiting}{' '}
      {decidedCount > 0 ? <>In that time your agent {decisionWords(decided)}.</> : 'Your agent has not decided any jobs in that time.'}
    </p>
  );
}

/** A short, cookie-safe fingerprint of a text (djb2, base 36). */
function shortHash(text: string): string {
  let hash = 5381;
  for (let at = 0; at < text.length; at += 1) hash = ((hash << 5) + hash + text.charCodeAt(at)) | 0;
  return (hash >>> 0).toString(36);
}

/**
 * Pages through decisions until enough real ones are found: an undone decision (back to New) sorts among
 * them. `complete` is false when it stopped at the call limit with more left, so an empty result means
 * only that the latest changes held no decision.
 */
async function latestDecisions(api: GatewayApi): Promise<{ items: Job[]; complete: boolean }> {
  const items: Job[] = [];
  let cursor: string | undefined;
  for (let call = 0; call < MAX_DECISION_CALLS; call += 1) {
    const page = await api.jobs({ sort: 'decided', limit: DECISIONS_SHOWN * 3, ...(cursor ? { cursor } : {}) });
    items.push(...page.items.filter((job) => DECIDED.has(job.status)));
    cursor = page.nextCursor ?? undefined;
    if (!cursor || items.length >= DECISIONS_SHOWN) break;
  }
  return { items: items.slice(0, DECISIONS_SHOWN), complete: cursor === undefined || items.length >= DECISIONS_SHOWN };
}

/** Every draft waiting for approval, read page by page: the Needs you item is keyed by the whole set. */
async function pendingDrafts(api: GatewayApi): Promise<Job[]> {
  const items: Job[] = [];
  let cursor: string | undefined;
  do {
    const page = await api.jobs({ draft: 'pending', limit: 50, ...(cursor ? { cursor } : {}) });
    items.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return items;
}

/** Everything waiting on the owner, most pressing first; the bar shows one at a time. */
function needsYouItems(drafts: Job[], failingInboxes: EmailInbox[], onboarding: Onboarding | null, source: DataSource, profile: Profile | null, now: Date): NeedsYouItem[] {
  const links = setupLinks(source);
  const items: NeedsYouItem[] = [];
  // First, or it would wait behind everything else: the bar shows one thing at a time, and this one can be put off a day.
  if (profile && !profile.done) items.push(profileReminder(profile, now));
  const waiting = drafts.filter((job) => job.draft !== null);
  const newest = waiting[0];
  if (newest?.draft) {
    const email = newest.draft.channel === 'email';
    const one = waiting.length === 1;
    items.push({
      // Every waiting draft in one item, keyed by the whole set (each draft and its version): one dismissal
      // covers them all, so inbox and setup alerts are never stuck behind a long draft queue, and any new or
      // rewritten draft changes the key and shows the bar again.
      key: `drafts:${shortHash(waiting.map((job) => `${job.id}.${String(job.draft?.version ?? 0)}`).sort().join(','))}`,
      message: one ? (
        <>
          Your agent wrote {email ? 'an email' : 'a message'}
          {newest.draft.to ? (
            <>
              {' '}to <b>{newest.draft.to}</b>
            </>
          ) : null}{' '}
          for <b>{jobTitle(newest)}</b>. It won&apos;t send it until you approve.
        </>
      ) : (
        <>
          Your agent wrote <b className="num">{waiting.length} messages</b> that wait for your approval, the newest for <b>{jobTitle(newest)}</b>.
          Nothing is sent until you approve.
        </>
      ),
      action: { href: '/agent#approval', label: one ? (email ? 'Review the email' : 'Review the message') : 'Review them' },
    });
  }
  for (const inbox of failingInboxes) {
    items.push({
      // One failure of one inbox: dismissing it never hides another inbox's. The gateway moves lastCheckedAt
      // only on a good check, so it stays put while an inbox keeps failing and changes once it recovers: a
      // later failure (even with the same error) gets a new key and shows the bar again.
      key: `inbox-failing:${inbox.id}:${shortHash(inboxCheckedAt(inbox) ?? 'never')}`,
      message: (
        <>
          The email inbox <b>{inbox.address}</b> could not be checked last time, so you may miss {inbox.enabled ? (inbox.checkReplies ? 'new jobs and replies' : 'new jobs') : 'replies'} in it.
        </>
      ),
      action: { href: '/sources?tab=inboxes', label: 'See your inboxes' },
    });
  }
  // "Setup is not finished" only while there is nowhere to read jobs from; anything else open is named as itself.
  if (hasNoSources(onboarding) && onboarding && onboarding.done < onboarding.required) {
    items.push({
      // The unfinished required steps and their states: a dismissal never carries over to a different step.
      key: `setup:${onboarding.steps
        .filter((step) => step.required && step.state !== 'done')
        .map((step) => `${step.id}.${step.state}`)
        .join('-')}`,
      message: (
        <>
          Setup is not finished: <span className="num">{onboarding.done} of {onboarding.required}</span> required steps done.
        </>
      ),
      action: { href: links.setup, label: 'Finish setup' },
    });
  } else {
    // Each key carries the step's state, so dismissing one never hides a different problem later.
    const whatsapp = openStep(onboarding, 'whatsapp');
    if (whatsapp) {
      items.push({
        key: `step:whatsapp.${whatsapp.state}`,
        message: <>WhatsApp is not linked, so you are missing jobs posted in your WhatsApp chats.</>,
        action: { href: '/gateway#setup', label: 'Link WhatsApp' },
      });
    }
    const instructions = openStep(onboarding, 'instructions');
    if (instructions) {
      items.push({
        key: `step:instructions.${instructions.state}`,
        message: <>Your agent has no general instructions yet: the roles, places and pay you want, and what to skip.</>,
        action: { href: links.instructions, label: 'Write them' },
      });
    }
    const agent = openStep(onboarding, 'agent');
    if (agent) {
      items.push({
        key: `step:agent.${agent.state}`,
        message: source === 'hosted' ? <>Your agent is not searching your websites. {agent.detail}</> : <>No AI agent is running, so new jobs and website searches are waiting for it.</>,
        action: { href: links.startAgent, label: source === 'hosted' ? 'See the agent key' : 'Start one' },
      });
    }
  }
  return items;
}

/** Asked once, and only when nothing else waits on the owner: dismissed, it stays away. The choice itself is on the Gateway page. */
const COPY_OFFER: NeedsYouItem = {
  key: 'phone-copy',
  message: <>Want to see your website jobs and approve drafts on your phone? Your account can keep a copy of them.</>,
  action: { href: '/gateway#phone-copy', label: 'See how' },
};

/** "New jobs", "Shortlisted jobs", "Duplicate jobs": the list's title for the chosen count. */
const listTitle = (status: JobStatus) => (status === 'duplicate' ? 'Duplicate jobs' : `${TILES.find((tile) => tile.status === status)?.label ?? 'New'} jobs`);

/**
 * The newest few jobs of the chosen count (New unless a tile was clicked), so a look at the shortlist
 * stays on Home (Tolu, 12 Dec 2026); "See all" and a single job open the Jobs page.
 */
function JobsList({ status, jobs, total, noSources, fellBack, source }: { status: JobStatus; jobs: Job[]; total: number; noSources: boolean; fellBack: boolean; source: DataSource }) {
  const title = listTitle(status);
  return (
    <Module title={title} aside="Newest first" className="lg:col-span-8 lg:self-start">
      {jobs.length === 0 ? (
        status === 'new' ? (
          <p className="px-4 py-3 text-[0.8125rem] text-muted">
            {noSources ? (
              <>
                {onOurServer(source) ? 'No new jobs: no job websites are set up yet.' : 'No new jobs: no chats, job websites or alert emails are set up yet.'}{' '}
                <Link href={setupLinks(source).setup} className="font-bold text-ink underline underline-offset-2">Set up where jobs come from</Link>
              </>
            ) : (
              'Nothing new right now. New jobs show here as they arrive.'
            )}
          </p>
        ) : (
          <p className="px-4 py-3 text-[0.8125rem] text-muted">No {title.toLowerCase()} yet.</p>
        )
      ) : (
        <>
          {fellBack ? <p className="border-b border-line-soft px-4 py-2 text-xs text-muted">Nothing new right now, so here is your shortlist.</p> : null}
          <ul>
            {jobs.map((job) => (
              <li key={job.id}>
                <JobRow job={job} href={jobsHref(status, job.id)} showBadge={false} />
              </li>
            ))}
          </ul>
          <p className="px-4 py-3 text-center text-[0.8125rem]">
            <Link href={jobsHref(status)} className="font-bold underline underline-offset-2">
              See all {plural(total, title.toLowerCase().replace(/ jobs$/, ' job'))}
            </Link>
          </p>
        </>
      )}
    </Module>
  );
}

function AgentDid({ jobs, complete, source }: { jobs: Job[]; complete: boolean; source: DataSource }) {
  return (
    <Module title="What your agent did" action={{ href: '/agent', label: 'All decisions' }}>
      {jobs.length === 0 && !complete ? (
        <p className="px-4 py-3 text-[0.8125rem] text-muted">
          No decisions among the latest changes to your jobs.{' '}
          <Link href="/agent" className="font-bold text-ink underline underline-offset-2">See every decision</Link>
        </p>
      ) : jobs.length === 0 ? (
        <p className="px-4 py-3 text-[0.8125rem] text-muted">
          Nothing yet. Once your agent is running, each job it shortlists, applies to or skips shows here with its reason.{' '}
          <Link href={setupLinks(source).startAgent} className="font-bold text-ink underline underline-offset-2">How to start it</Link>
        </p>
      ) : (
        <ul>
          {jobs.map((job) => {
            const company = jobCompany(job);
            return (
              <li key={job.id} className="border-b border-line-soft px-4 py-3 last:border-b-0">
                <div className="flex items-center justify-between gap-2">
                  <StatusBadge status={job.status} kind={job.kind} />
                  {job.statusChangedAt ? <span className="num text-xs text-muted">{formatWhen(job.statusChangedAt)}</span> : null}
                </div>
                <Link href={jobsHref(job.status, job.id, job.kind)} className="mt-1.5 block truncate text-[0.8125rem] font-bold">
                  {jobTitle(job)}
                  {company ? <span className="font-normal text-muted"> · {company}</span> : null}
                </Link>
                {job.note ? <p className="mt-0.5 line-clamp-2 text-xs text-muted">{job.note}</p> : null}
              </li>
            );
          })}
        </ul>
      )}
    </Module>
  );
}

/** Kept from the old Jobs page: what the top bar does not already say. */
function GatewayBox({
  health,
  everything,
  newest,
  lastDecided,
  decisionsComplete,
  hosted,
}: {
  health: Health | null;
  everything: Summary;
  newest: string | null;
  lastDecided: string | null;
  /** false when the latest changes held no decision but older ones were not read: then it is not "never". */
  decisionsComplete: boolean;
  /** No gateway to describe: only the jobs are. */
  hosted: boolean;
}) {
  const stored = everything.new + everything.shortlisted + everything.applied + everything.skipped + everything.contacted + everything.replied;
  return (
    <Module title={hosted ? 'At a glance' : 'Gateway'} action={hosted ? { href: '/sources', label: 'Your websites' } : { href: '/gateway', label: 'Details' }}>
      <dl className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] gap-x-3 gap-y-1.5 px-4 py-3 text-xs">
        {!hosted && health?.whatsapp !== 'open' && health?.whatsapp !== 'off' ? (
          <>
            <dt className="text-muted">WhatsApp</dt>
            {/* Paused on Sources is the owner's choice, not a fault: ink, not red. */}
            <dd className={`font-bold ${health?.whatsapp === 'paused' ? '' : 'text-red'}`}>{health ? health.whatsapp.replace('_', ' ') : 'Gateway not running'}</dd>
          </>
        ) : null}
        <dt className="text-muted">Last job found</dt>
        <dd className="num"><TimeAgo iso={newest} /></dd>
        <dt className="text-muted">Agent last decided</dt>
        <dd className="num"><TimeAgo iso={lastDecided} never={decisionsComplete ? 'never' : 'not among the latest changes'} /></dd>
        <dt className="text-muted">Drafts to approve</dt>
        <dd className="num">
          {everything.drafts.pending > 0 ? (
            <Link href="/agent#approval" className="font-bold underline underline-offset-2">
              {everything.drafts.pending} waiting for you
            </Link>
          ) : (
            'None waiting'
          )}
        </dd>
        <dt className="text-muted">Jobs stored</dt>
        <dd className="num">
          {plural(stored, 'job')}, {plural(everything.duplicate, 'repost')}
        </dd>
      </dl>
    </Module>
  );
}

/** Before the first job without a gateway: the three steps, and what the app would add. */
function FirstWebsiteVisit({ onboarding }: { onboarding: Onboarding }) {
  return (
    <div className="page-shell grid grid-cols-1 gap-2 lg:grid-cols-12">
      <div className="lg:col-span-12">
        <PageHeader title="Welcome. Let's find your first jobs.">
          Add the job websites you use. Your AI agent searches them every day, lists the jobs that fit you here, and writes applications that wait for your approval.
        </PageHeader>
      </div>
      <SetupChecklist onboarding={onboarding} hidden={false} hideable={false} />
      <MoreWithApp className="lg:col-span-12" />
    </div>
  );
}

/** Before the first job: the setup steps, the chats to start with, and what fills the page later. */
function FirstVisit({ onboarding }: { onboarding: Onboarding }) {
  const api = useJobsApi();
  const chatsLeft = onboarding.steps.some((step) => step.id === 'chats' && step.state === 'needs_you');
  // A gateway older than suggested chats: the list is simply not offered.
  const suggested = useQuery({ queryKey: gatewayKeys.suggestedChats(), queryFn: () => api.suggestedChats(), enabled: chatsLeft });
  // WhatsApp channels cannot be read, so only Telegram channels are offered (as on Sources).
  const chats = (suggested.data?.items ?? []).filter((chat) => !chat.monitored && (chat.type !== 'channel' || chat.platform === 'telegram')).slice(0, SUGGESTED_SHOWN);

  return (
    <div className="page-shell grid grid-cols-1 gap-2 lg:grid-cols-12">
      <div className="lg:col-span-12">
        <PageHeader title="Welcome. Let's find your first jobs.">
          The gateway reads the chats you choose and turns every job post into one list. Your AI agent works through that list for you.
        </PageHeader>
      </div>
      <SetupChecklist onboarding={onboarding} hidden={false} hideable={false}>
        {chats.length > 0 ? (
          <div className="border-t border-line">
            <h3 className="px-3 pt-3 pb-1 text-[0.8125rem] font-bold">Chats to start with</h3>
            <p className="px-3 text-xs text-muted">Suggested because their names mention jobs, hiring or talent. The gateway reads only the chats you choose to watch.</p>
            <ul className="mt-1">
              {chats.map((chat) => (
                <UnwatchedChatRow key={chat.id} chat={chat} />
              ))}
            </ul>
            <p className="border-t border-line-soft px-3 py-3 text-[0.8125rem]">
              <Link href="/sources#chats" className="font-bold underline underline-offset-2">See all chats</Link>
            </p>
          </div>
        ) : null}
      </SetupChecklist>
      <Module title="New jobs" className="lg:col-span-4">
        <p className="px-4 py-3 text-[0.8125rem] text-muted">
          <b className="text-ink">Nothing yet.</b> Jobs from the chats you watch appear here within seconds, flyers and voice notes included.
        </p>
      </Module>
      <Module title="What your agent did" className="lg:col-span-4">
        <p className="px-4 py-3 text-[0.8125rem] text-muted">
          <b className="text-ink">Nothing yet.</b> Once your agent is running, every decision shows here with its reason. You can undo any of them.
        </p>
      </Module>
      <Module title="More places to look" className="lg:col-span-4">
        <p className="px-4 py-3 text-[0.8125rem] text-muted">
          Telegram, job websites and job alert emails can feed the same list.{' '}
          <Link href="/sources" className="font-bold text-ink underline underline-offset-2">Add them on Sources</Link>
        </p>
      </Module>
    </div>
  );
}

/** Jobs that can be shown while nothing is new: the shortlist, read only when it is needed. */
const shortlistParams = { status: 'shortlisted', kind: 'job', limit: NEW_JOBS_SHOWN } as const;

/**
 * Home, read from the gateway in the browser (H4). `asked` is a count tile's status from the address;
 * `dismissed` the Needs you items hidden in this browser (a dashboard cookie, read on the server).
 */
export function HomeView({ asked, dismissed }: { asked: JobStatus | null; dismissed: string[] }) {
  const api = useJobsApi();
  const source = useDataSource();
  const copyOffer = useCopyOffer();
  const listParams = { status: asked ?? 'new', kind: 'job', limit: NEW_JOBS_SHOWN } as const;
  // A gateway older than onboarding has no such route: Home shows the daily view then.
  const onboardingQuery = useQuery({ queryKey: gatewayKeys.onboarding(), queryFn: () => api.onboarding().catch(() => null) });
  // The 24-hour window is worked out when it is read, so the key stays the same while the time moves on.
  const summaryQuery = useQuery({
    queryKey: gatewayKeys.summary('job', 'last-24h'),
    queryFn: () => api.summary('job', new Date(Date.now() - DAY_MS).toISOString()),
  });
  const everythingQuery = useQuery({ queryKey: gatewayKeys.summary(undefined, undefined), queryFn: () => api.summary() });
  const listQuery = useQuery({ queryKey: gatewayKeys.jobList(listParams), queryFn: () => api.jobs(listParams) });
  const decidedQuery = useQuery({ queryKey: gatewayKeys.latestDecisions(), queryFn: () => latestDecisions(api) });
  const newestQuery = useQuery({ queryKey: gatewayKeys.jobList({ limit: 1 }), queryFn: () => api.jobs({ limit: 1 }) });
  const draftsQuery = useQuery({ queryKey: gatewayKeys.pendingDrafts(), queryFn: () => pendingDrafts(api).catch(() => null) });
  const healthQuery = useQuery({ queryKey: gatewayKeys.health(), queryFn: () => api.health().catch(() => null) });
  // Only for the Needs you bar: without the list, failing inboxes are simply not mentioned.
  const inboxesQuery = useQuery({ queryKey: gatewayKeys.emailInboxes(), queryFn: () => api.emailInboxes().catch(() => null) });
  // A gateway from before the profile has no such route: no icon, name or reminder then.
  const profileQuery = useQuery({ queryKey: gatewayKeys.profile(), queryFn: () => browserGateway.profile().catch(() => null), enabled: source === 'gateway' });
  // No tile chosen and nothing new: the shortlist instead, as on the Jobs page (Tolu, 12 Dec 2026).
  const fallBack = !asked && listQuery.data?.items.length === 0 && (summaryQuery.data?.shortlisted ?? 0) > 0;
  const shortlistQuery = useQuery({ queryKey: gatewayKeys.jobList(shortlistParams), queryFn: () => api.jobs(shortlistParams), enabled: fallBack });

  const queries = [onboardingQuery, summaryQuery, everythingQuery, listQuery, decidedQuery, newestQuery, draftsQuery, healthQuery, inboxesQuery];
  const failed = queries.find((query) => query.isError);
  if (failed) return <LoadFailed error={failed.error} onRetry={() => Promise.all(queries.map((query) => query.refetch()))} />;
  if (queries.some((query) => query.isPending) || (fallBack && shortlistQuery.isPending) || (source === 'gateway' && profileQuery.isPending)) return <Loading />;
  const onboarding = onboardingQuery.data ?? null;
  const summary = summaryQuery.data;
  const everything = everythingQuery.data;
  const firstJobs = listQuery.data;
  const decided = decidedQuery.data;
  const newest = newestQuery.data;
  const drafts = draftsQuery.data ?? null;
  const health = healthQuery.data ?? null;
  const inboxes = inboxesQuery.data ?? null;
  const profile = profileQuery.data ?? null;
  if (!summary || !everything || !firstJobs || !decided || !newest) return <Loading />;
  const now = new Date();

  // The first visit lasts until the first job arrives. Someone with jobs already sees the daily view,
  // with any setup step still left as an item in the Needs you bar, rather than "find your first jobs".
  if (onboarding && !onboarding.firstJob) return source === 'hosted' ? <FirstWebsiteVisit onboarding={onboarding} /> : <FirstVisit onboarding={onboarding} />;

  const show: JobStatus = fallBack ? 'shortlisted' : (asked ?? 'new');
  const shownJobs = fallBack && shortlistQuery.data ? shortlistQuery.data : firstJobs;
  const decisions = decided.items;
  const failingInboxes = (inboxes?.items ?? []).filter((inbox) => inboxProblem(inbox) !== null);
  const needsYou = needsYouItems(drafts ?? [], failingInboxes, onboarding, source, profile, now);

  return (
    <div className="page-shell grid grid-cols-1 gap-2 lg:grid-cols-12">
      <div className="lg:col-span-12">
        <PageHeader title={greeting(now, profile?.profile.callName ?? null)} action={summary.new > 0 ? { href: '/jobs', label: 'Go to new jobs' } : undefined} corner={profile ? <ProfileLink /> : undefined}>
          <SummaryLine summary={summary} />
        </PageHeader>
      </div>
      <div className="empty:hidden lg:col-span-12">
        <NeedsYouBar items={needsYou.length > 0 || !copyOffer ? needsYou : [COPY_OFFER]} dismissed={dismissed} />
      </div>
      <CountTiles
        className="lg:col-span-12"
        tiles={TILES.map((tile) => ({
          key: tile.status,
          label: tile.label,
          short: tile.short,
          value: summary[tile.status],
          // The tiles choose what the list below shows, here on Home.
          href: `/?show=${tile.status}`,
          current: tile.status === show,
          signal: tile.status === 'new',
        }))}
      />
      <JobsList status={show} jobs={shownJobs.items} total={summary[show]} noSources={hasNoSources(onboarding)} fellBack={show !== (asked ?? 'new')} source={source} />
      <div className="flex min-w-0 flex-col gap-4 sm:gap-6 lg:col-span-4">
        <AgentDid jobs={decisions} complete={decided.complete} source={source} />
        <GatewayBox
          health={health}
          everything={everything}
          newest={newest.items[0]?.createdAt ?? null}
          lastDecided={decisions[0]?.statusChangedAt ?? null}
          decisionsComplete={decided.complete}
          hosted={onOurServer(source)}
        />
        {source === 'hosted' ? <MoreWithApp /> : null}
      </div>
    </div>
  );
}
