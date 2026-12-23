'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { AgentInstructionsPanel } from '@/components/agent-instructions-panel';
import { AgentKeyModule } from '@/components/agent-key-module';
import { onOurServer, useDataSource, useGatewayAway, useJobsApi } from '@/components/data-source';
import { DraftPanel } from '@/components/draft-panel';
import { ExpandableText } from '@/components/expandable-text';
import { Module } from '@/components/module';
import { MoreWithApp } from '@/components/more-with-app';
import { PageHeader } from '@/components/page-header';
import { Pager } from '@/components/pager';
import { SourceIcon } from '@/components/source-icon';
import { ScrollToHash } from '@/components/scroll-to-hash';
import { StatusBadge } from '@/components/status-badge';
import { TabRow } from '@/components/tab-row';
import type { Done } from '@/lib/done-notice';
import { formatFull } from '@/lib/format';
import { shortDay } from '@/lib/job-history';
import type { GatewayApi } from '@/lib/gateway-core';
import { instructionsChoices, openingChoice } from '@/lib/instructions-for';
import { jobTitle, sourceLabel } from '@/lib/job-view';
import { newerPage, olderPage, pageNumber, setPaging, type Paging } from '@/lib/paging';
import { gatewayKeys } from '@/lib/query-keys';
import type { Instructions, InstructionPlatform, Job, JobSite, SendPolicy } from '@/schemas/gateway.schema';
import { DoneLine } from './done-line';
import { RetryButton } from '@/components/retry-button';
import { NoticesModule } from '@/components/notices-module';
import { NotificationsModule } from '@/components/notifications-module';
import { RouteSkeleton } from '@/components/page-skeletons';
import { SkillsModule } from '@/components/skills-module';
import { NotesModule } from './notes-module';
import { UndoDecision } from './undo-decision';

const FILTERS = [
  { value: undefined, label: 'All' },
  { value: 'applied', label: 'Applied' },
  { value: 'shortlisted', label: 'Shortlisted' },
  { value: 'skipped', label: 'Skipped' },
] as const;

export type Filter = (typeof FILTERS)[number]['value'];

/** Decisions per page (docs/ui-redesign-plan.md, Agent page). */
const PAGE_SIZE = 10;
/** Drafts shown at once; more wait behind these. */
const DRAFT_LIMIT = 20;
/** Gateway calls at most to fill one page of decisions when many jobs were put back to New. */
const MAX_DECISION_CALLS = 5;

const PLATFORM_NAMES: Record<InstructionPlatform, string> = { whatsapp: 'WhatsApp', telegram: 'Telegram', web: 'Job websites', email: 'Alert emails' };
const SENDING: Record<SendPolicy, string> = { draft: 'Draft only, you approve', send: 'May send' };

/** The job on the Jobs page, selected (the link agreed in the redesign plan). */
function jobHref(job: Job): string {
  const params = new URLSearchParams();
  if (job.kind === 'opportunity') params.set('view', 'opportunities');
  params.set('status', job.status);
  params.set('job', job.id);
  return `/jobs?${params.toString()}`;
}

function agentHref(status: Filter, paging: Paging = { trail: [] }): string {
  const params = new URLSearchParams();
  if (status) params.set('status', status);
  setPaging(params, paging);
  const text = params.toString();
  return text ? `/agent?${text}` : '/agent';
}

/**
 * One page of decisions. The gateway's decided list also holds jobs put back to New (Undo, "Back to
 * new"), which are not decisions, and it can only filter on one status. So this asks again, each time
 * for just the rows still missing, until the page has PAGE_SIZE decisions: the cursor then sits right
 * after the last row used, and nothing is skipped or shown twice.
 */
async function decisionPage(api: GatewayApi, status: Filter, cursor: string | undefined): Promise<{ items: Job[]; nextCursor: string | null }> {
  const items: Job[] = [];
  let next = cursor;
  for (let call = 0; call < MAX_DECISION_CALLS; call += 1) {
    const page = await api.jobs({ sort: 'decided', status, limit: PAGE_SIZE - items.length, ...(next ? { cursor: next } : {}) });
    items.push(...page.items.filter((job) => job.status !== 'new'));
    next = page.nextCursor ?? undefined;
    if (!next || items.length >= PAGE_SIZE) break;
  }
  return { items, nextCursor: next ?? null };
}

/**
 * The Agent page, read from the gateway in the browser (H4). Each block keeps its own failure, so the
 * others still show; changing the filter or page keeps the last page on screen until the next one lands. The
 * skills come from our own server, so they show only with accounts.
 */
export function AgentView({ status, done, asked, paging, accounts }: { status: Filter; done: Done | undefined; asked: string | undefined; paging: Paging; accounts: boolean }) {
  const api = useJobsApi();
  const source = useDataSource();
  const hosted = onOurServer(source);
  const away = useGatewayAway();
  const draftsQuery = useQuery({
    queryKey: gatewayKeys.jobList({ draft: 'pending', limit: DRAFT_LIMIT }),
    queryFn: () => api.jobs({ draft: 'pending', limit: DRAFT_LIMIT }),
  });
  // An older gateway without instructions still shows the rest of the page.
  const instructionsQuery = useQuery({ queryKey: gatewayKeys.instructions(), queryFn: () => api.instructions() });
  // A failed decisions call (an old or edited cursor, say) stays inside its own module.
  const decidedQuery = useQuery({
    queryKey: gatewayKeys.decisions(status, paging.cursor),
    queryFn: () => decisionPage(api, status, paging.cursor),
    placeholderData: keepPreviousData,
  });

  // Read from our server, the instructions are written here, for each website too.
  const sitesQuery = useQuery({ queryKey: gatewayKeys.jobSites(), queryFn: () => api.jobSites().catch(() => null), enabled: hosted });

  if (hosted && sitesQuery.isPending) return <AgentLoading />;
  if (draftsQuery.isPending || instructionsQuery.isPending || decidedQuery.isPending) return <AgentLoading />;
  const drafts = draftsQuery.data ?? null;
  const instructions = instructionsQuery.data ?? null;
  const decided = decidedQuery.data ?? null;
  // No count matches the list exactly (the summary also counts drafts on duplicates), so past one
  // page this says only that more wait.
  const moreDrafts = drafts !== null && drafts.nextCursor !== null;
  const newer = newerPage(paging);
  const decisions = decided?.items ?? [];

  return (
    <div className="page-shell grid grid-cols-1 items-start lg:grid-cols-12">
      <div className="flex flex-col gap-3 lg:col-span-12">
      <PageHeader title="Your agent">
        <p>Approve what it wrote, tell it what you want, and check what it decided.</p>
        {drafts?.items.length === 0 ? (
          <p id="approval" className="scroll-mt-2">
            Nothing is waiting for your approval.
          </p>
        ) : null}
      </PageHeader>
      <DoneLine done={done} />
      </div>

      {/* What waits and what was decided on the left; how the agent is set up on the right. */}
      <div className="flex min-w-0 flex-col gap-4 sm:gap-5 lg:col-span-7">

      {drafts === null ? (
        <Module id="approval" title="Waiting for your approval" className="scroll-mt-2">
          <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-4 text-[0.8125rem] text-muted">
            <p>The drafts waiting for your approval could not be loaded, so none are shown right now.</p>
            <RetryButton onRetry={() => draftsQuery.refetch()} />
          </div>
        </Module>
      ) : drafts.items.length > 0 ? (
        <Module id="approval" title="Waiting for your approval" aside={`${String(drafts.items.length)}${moreDrafts ? '+' : ''} ${drafts.items.length === 1 ? 'draft' : 'drafts'}`} needsOwner className="scroll-mt-2">
          {/* One draft open at a time, so ten of them are still a short list. Only the first Approve is red. */}
          {drafts.items.map((job, index) =>
            job.draft ? (
              <DraftPanel key={job.id} jobId={job.id} draft={job.draft} variant="approval" quiet={index > 0} open={index === 0} forJob={{ title: jobTitle(job), href: jobHref(job) }} />
            ) : null,
          )}
          {moreDrafts ? <p className="border-t border-line-soft px-5 py-3 text-xs text-muted">More drafts are waiting. Approve or send back some of these to see the rest.</p> : null}
        </Module>
      ) : null}

      <Module title="What it decided">
        <TabRow
          label="Filter decisions"
          className="mx-5 my-3"
          tabs={FILTERS.map((filter) => ({ key: filter.label, href: agentHref(filter.value), current: status === filter.value, label: filter.label }))}
        />
        {decided === null ? (
          <p role="alert" className="px-5 py-4 text-[0.8125rem] text-muted">
            The decisions could not be loaded.{' '}
            <Link href={agentHref(status)} className="font-medium text-ink underline">
              Open the first page
            </Link>
          </p>
        ) : decisions.length === 0 ? (
          <p className="px-5 py-4 text-[0.8125rem] text-muted">No decisions here yet. When your agent or you shortlist, apply to or skip a job, it shows here with the reason.</p>
        ) : (
          <ul>
            {decisions.map((job) => (
              <li key={job.id} className="flex items-start gap-3 border-b border-line-soft px-5 py-3.5 last:border-b-0">
                <div className="min-w-0 flex-1">
                  <Link href={jobHref(job)} className="block truncate text-[0.8125rem] font-bold no-underline hover:underline">
                    {jobTitle(job)}
                  </Link>
                  <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted">
                    <SourceIcon platform={job.post.platform} className="size-3 shrink-0" />
                    <span className="truncate">{sourceLabel(job)}</span>
                    {job.statusChangedAt ? (
                      <time dateTime={job.statusChangedAt} title={formatFull(job.statusChangedAt)} className="num shrink-0">
                        · {shortDay(job.statusChangedAt)}
                      </time>
                    ) : null}
                  </p>
                  {job.note ? <p className="mt-1 text-xs text-pretty">{job.note}</p> : null}
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  {/* Filtered to one status, the badge would repeat on every row (DESIGN.md, Status badges). */}
                  {status ? null : <StatusBadge status={job.status} />}
                  <UndoDecision jobId={job.id} jobTitle={jobTitle(job)} status={job.status} changedAt={job.statusChangedAt} />
                </div>
              </li>
            ))}
          </ul>
        )}
        <Pager
          label="Decision pages"
          page={pageNumber(paging)}
          newerHref={newer ? agentHref(status, newer) : null}
          olderHref={decided?.nextCursor ? agentHref(status, olderPage(paging, decided.nextCursor)) : null}
        />
      </Module>
      </div>

      <div className="flex min-w-0 flex-col gap-4 sm:gap-5 lg:col-span-5">
      {hosted ? (
        <>
          <ScrollToHash />
          {source === 'hosted' || away ? <AgentKeyModule away={source === 'copy'} className="scroll-mt-2" /> : null}
          <HostedInstructions instructions={instructions} sites={sitesQuery.data?.items ?? null} asked={asked} onRetry={() => instructionsQuery.refetch()} copy={source === 'copy'} />
        </>
      ) : (
        <Module title="What you told your agent" action={{ href: '/gateway#instructions', label: 'Change' }}>
          {instructions ? <Follows instructions={instructions} /> : <p className="px-5 py-4 text-[0.8125rem] text-muted">The gateway did not answer, so the instructions cannot be shown right now.</p>}
        </Module>
      )}

      {source === 'gateway' ? <NotesModule /> : null}

      {source === 'gateway' ? <NoticesModule /> : null}

      {accounts ? <NotificationsModule className="scroll-mt-2" /> : null}

      {accounts ? <SkillsModule gateway={source === 'gateway'} /> : null}

      {source === 'hosted' ? <MoreWithApp /> : null}
      </div>
    </div>
  );
}

/** What an agent on our server reads: the general instructions, the websites' and each website's own. */
const HOSTED_TARGETS = /^(general|web$|site:)/;

/** The instructions editor when our server has them, where it is on this page instead of the Gateway page. */
function HostedInstructions({
  instructions,
  sites,
  asked,
  onRetry,
  copy,
}: {
  instructions: Instructions | null;
  sites: JobSite[] | null;
  asked: string | undefined;
  onRetry: () => Promise<unknown>;
  /** On a gateway's copy, sending without asking is turned on for everything only on the gateway. */
  copy: boolean;
}) {
  if (!instructions) {
    return (
      <Module id="instructions" title="Instructions for your agent" className="scroll-mt-2">
        <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-4 text-[0.8125rem] text-muted">
          <p>Your instructions could not be loaded.</p>
          <RetryButton onRetry={onRetry} />
        </div>
      </Module>
    );
  }
  const choices = instructionsChoices(instructions, [], sites ?? [], []).filter((choice) => HOSTED_TARGETS.test(choice.value));
  return <AgentInstructionsPanel choices={choices} {...openingChoice(asked, choices, { site: sites === null })} path="/agent" canSpeak={false} canSendAll={!copy} className="scroll-mt-2" />;
}

/** General instructions in brief, the Sending setting in words, and which places add their own. */
function Follows({ instructions }: { instructions: Instructions }) {
  const ownPlatforms = instructions.platforms.filter((level) => level.instructions || level.sendPolicy);
  const ownChats = instructions.chats.length;
  const ownSites = instructions.sources.length;
  const ownInboxes = instructions.inboxes.length;
  const extra = [
    ownChats > 0 ? `${String(ownChats)} ${ownChats === 1 ? 'chat' : 'chats'}` : null,
    ownSites > 0 ? `${String(ownSites)} job ${ownSites === 1 ? 'site' : 'sites'}` : null,
    ownInboxes > 0 ? `${String(ownInboxes)} alert ${ownInboxes === 1 ? 'inbox' : 'inboxes'}` : null,
  ].filter(Boolean);

  return (
    <dl className="grid grid-cols-1 gap-x-3 gap-y-1 px-5 py-4 text-[0.8125rem] sm:grid-cols-[7rem_1fr]">
      <dt className="text-muted">Instructions</dt>
      <dd className="mb-1.5 sm:mb-0">
        {instructions.general.instructions ? (
          <ExpandableText>{instructions.general.instructions}</ExpandableText>
        ) : (
          <span className="text-muted">Nothing yet, so your agent decides for itself.</span>
        )}
      </dd>
      <dt className="text-muted">Sending</dt>
      <dd className="mb-1.5 sm:mb-0">{SENDING[instructions.general.effectiveSendPolicy]}</dd>
      {ownPlatforms.length === 0 && extra.length === 0 ? null : (
        <>
      <dt className="text-muted">Different for</dt>
      <dd>
          <ul className="flex flex-col gap-0.5">
            {ownPlatforms.map((level) => (
              <li key={level.platform} className="flex flex-wrap items-center gap-x-1.5">
                <SourceIcon platform={level.platform} />
                <span>{PLATFORM_NAMES[level.platform]}</span>
                {level.sendPolicy ? <span className="text-xs text-muted">· {SENDING[level.sendPolicy]}</span> : null}
              </li>
            ))}
            {extra.length > 0 ? <li className="num">{new Intl.ListFormat('en-GB', { type: 'conjunction' }).format(extra.filter((part): part is string => part !== null))}</li> : null}
          </ul>
      </dd>
        </>
      )}
    </dl>
  );
}

/** The Agent page's loading shape, for the gateway and for website-only accounts (RouteSkeleton picks it). */
export function AgentLoading() {
  return <RouteSkeleton />;
}
