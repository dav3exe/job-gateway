import { Suspense } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { z } from 'zod';
import { JobDetail } from '@/components/job-detail';
import { JobDetailsPanel } from '@/components/job-details-panel';
import { JobRow } from '@/components/job-row';
import { Module } from '@/components/module';
import { PageHeader } from '@/components/page-header';
import { Pager } from '@/components/pager';
import { RevealOnSmallScreens } from '@/components/reveal-on-small-screens';
import type { SourcePlatform } from '@/components/source-icon';
import { SourceMultiSelect } from '@/components/source-multi-select';
import { StatusBadge } from '@/components/status-badge';
import { TabRow, type Tab } from '@/components/tab-row';
import { gateway } from '@/lib/gateway';
import { newerPage, olderPage, pageNumber, pagingParamsSchema, readPaging, setPaging, type Paging } from '@/lib/paging';
import { parseSources } from '@/lib/sources';
import { jobStatusSchema, type Job, type JobStatus } from '@/schemas/gateway.schema';
import { CaughtUp } from './caught-up';
import Loading from './loading';

export const metadata: Metadata = { title: 'Jobs · Job gateway' };

const paramsSchema = z.object({
  status: jobStatusSchema.catch('new').default('new'),
  /** jobs: posts to apply to. opportunities: leads to reach out to. */
  view: z.enum(['jobs', 'opportunities']).catch('jobs').default('jobs'),
  /** "pending": only jobs whose message waits for your approval, whatever their status. */
  draft: z.enum(['pending']).optional().catch(undefined),
  job: z.string().max(64).optional().catch(undefined),
  from: z.string().max(60).optional().catch(undefined),
  ...pagingParamsSchema,
});

/** Jobs per page: short enough that the Selected job panel stays close below on a phone. */
const PAGE_SIZE = 15;

type View = 'jobs' | 'opportunities';
type Count = { status: JobStatus; label: string; short: string };

const COUNTS: Record<View, Count[]> = {
  jobs: [
    { status: 'new', label: 'New', short: 'New' },
    { status: 'shortlisted', label: 'Shortlisted', short: 'Short' },
    { status: 'applied', label: 'Applied', short: 'Applied' },
    { status: 'skipped', label: 'Skipped', short: 'Skip' },
    { status: 'duplicate', label: 'Duplicates', short: 'Dupes' },
  ],
  opportunities: [
    { status: 'new', label: 'To contact', short: 'New' },
    // Agents shortlist leads too (a draft waiting on the owner's pitch): without this they were counted but unseen.
    { status: 'shortlisted', label: 'Shortlisted', short: 'Short' },
    { status: 'contacted', label: 'Contacted', short: 'Sent' },
    { status: 'replied', label: 'Replied', short: 'Replied' },
    { status: 'skipped', label: 'Not interested', short: 'No' },
    { status: 'duplicate', label: 'Duplicates', short: 'Dupes' },
  ],
};

const INTRO: Record<View, string> = {
  jobs: 'Every job found in your chats, websites and alert emails. Open one to read the full post, then shortlist, mark applied or skip.',
  opportunities: 'Not job posts: teams that might need you, recorded by your agent. Reach out, then mark each one contacted or replied.',
};

const JOB_SOURCES = ['whatsapp', 'telegram', 'web', 'email'] as const;

/** The setup steps that give the gateway somewhere to read jobs from. */
const SOURCE_STEPS: ReadonlySet<string> = new Set(['chats', 'inboxes', 'sites']);

interface HrefOptions {
  view?: View;
  /** Leave the status out, so the page picks it: New, or Shortlisted when nothing is new. */
  auto?: boolean;
  job?: string | undefined;
  from?: SourcePlatform[];
  paging?: Paging;
  draft?: 'pending' | undefined;
}

/** Every link on this page keeps its state in the URL, so the minute refresh and Back keep your place. */
function href(status: JobStatus, { view = 'jobs', auto = false, job, from = [], paging = { trail: [] }, draft }: HrefOptions = {}): string {
  const params = new URLSearchParams();
  setPaging(params, paging);
  if (view !== 'jobs') params.set('view', view);
  if (draft) params.set('draft', draft);
  // Always named, even New: an address without a status means "pick for me" (see JobsContent).
  else if (!auto) params.set('status', status);
  if (from.length > 0) params.set('from', from.join(','));
  if (job) params.set('job', job);
  const text = params.toString();
  return text ? `/jobs?${text}` : '/jobs';
}

/** "1 job", "7 jobs", "2 leads". */
function countWords(count: number, view: View): string {
  const noun = view === 'opportunities' ? 'lead' : 'job';
  return `${String(count)} ${noun}${count === 1 ? '' : 's'}`;
}

async function JobsContent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = await searchParams;
  const parsed = paramsSchema.parse(raw);
  const { view, draft, job: selectedId } = parsed;
  /**
   * Opened without a status (the nav tab, Home, the Jobs and Opportunities tabs): New (To contact), or the
   * shortlist when nothing is new, so the page never opens on an empty list while there is work waiting
   * (Tolu, 12 Dec 2026). A chosen status is kept.
   */
  const pickForMe = raw.status === undefined && !draft;
  const kind = view === 'opportunities' ? 'opportunity' : 'job';
  const from = parseSources(parsed.from, JOB_SOURCES);
  const paging = readPaging(parsed);
  const [summary, otherSummary, everything, firstList, onboarding] = await Promise.all([
    gateway.summary(kind),
    gateway.summary(kind === 'job' ? 'opportunity' : 'job'),
    gateway.summary(),
    gateway.jobs({
      limit: PAGE_SIZE,
      // Drafts waiting for you are listed whatever their status and kind, matching the count that links here.
      ...(draft ? { draft } : { status: parsed.status, kind }),
      ...(paging.cursor ? { cursor: paging.cursor } : {}),
      ...(from.length > 0 ? { platform: from.join(',') } : {}),
    }),
    // A gateway older than onboarding has no such route; the setup hint is simply not shown then.
    gateway.onboarding().catch(() => null),
  ]);
  let status: JobStatus = parsed.status;
  let list = firstList;
  if (pickForMe && firstList.items.length === 0 && !paging.cursor) {
    const shortlist = await gateway.jobs({ limit: PAGE_SIZE, status: 'shortlisted', kind, ...(from.length > 0 ? { platform: from.join(',') } : {}) });
    if (shortlist.items.length > 0) {
      status = 'shortlisted';
      list = shortlist;
    }
  }
  /** Nothing new and nothing shortlisted: next steps instead of an empty list and a blank job panel. */
  const caughtUp = view === 'jobs' && !draft && status === 'new' && list.items.length === 0;
  const [health, newest] = caughtUp
    ? await Promise.all([gateway.health().catch(() => null), gateway.jobs({ limit: 1 }).catch(() => null)])
    : [null, null];
  /**
   * Only a gateway with nowhere to read jobs from is "not set up": no watched chat, alert inbox or job site.
   * Then an empty list points at the checklist; otherwise it never mentions setup (Tolu, 12 Dec 2026).
   */
  const noSources = onboarding !== null && !onboarding.steps.some((step) => SOURCE_STEPS.has(step.id) && step.state === 'done');
  /** The owner's general instructions are not written yet (the setup step of that name). */
  const noInstructions = onboarding?.steps.some((step) => step.id === 'instructions' && step.state !== 'done') ?? false;
  const counts = COUNTS[view];
  const current = counts.find((count) => count.status === status) ?? counts[0];
  /** A view's count adds up only the statuses it has a filter for (not duplicates), so it never points at nothing. */
  const total = (s: typeof summary, of: View) => COUNTS[of].reduce((sum, count) => (count.status === 'duplicate' ? sum : sum + s[count.status]), 0);
  const views: { view: View; label: string; count: number }[] = [
    { view: 'jobs', label: 'Jobs', count: total(kind === 'job' ? summary : otherSummary, 'jobs') },
    { view: 'opportunities', label: 'Opportunities', count: total(kind === 'opportunity' ? summary : otherSummary, 'opportunities') },
  ];
  const viewTabs: Tab[] = views.map((option) => ({
    key: option.view,
    href: href('new', { view: option.view, from, auto: true }),
    current: view === option.view && !draft,
    label: option.label,
    count: option.count,
  }));
  // Drafts waiting for you stay reachable here until the Agent page takes over approving them.
  if (everything.drafts.pending > 0) {
    viewTabs.push({ key: 'drafts', href: href('new', { view, from, draft: 'pending' }), current: Boolean(draft), label: 'Drafts to approve', count: everything.drafts.pending });
  }
  const listTitle = draft
    ? 'Drafts waiting for you'
    : view === 'opportunities'
      ? status === 'new'
        ? 'Leads to reach out to'
        : status === 'duplicate'
          ? 'Duplicate leads'
          : `${current?.label ?? 'To contact'} leads`
      : status === 'duplicate'
        ? 'Duplicate jobs'
        : `${current?.label ?? 'New'} jobs`;
  // The count in the list's head is exact only without a source filter (the summary counts every source).
  const listCount = from.length > 0 ? null : draft ? everything.drafts.pending : summary[status];
  const selected: Job | undefined =
    list.items.find((item) => item.id === selectedId) ??
    (selectedId ? await gateway.job(selectedId).catch(() => undefined) : undefined) ??
    list.items[0];

  return (
    // At desktop width the page is exactly the height left under the top bar (2.5 rem) and main's padding
    // (0.5 rem above, 4 rem below for the voice note player), so it fits one screen and the list and job scroll inside.
    <div className="page-shell flex flex-col lg:h-[calc(100dvh-7rem)]">
      <PageHeader title="Jobs">
        <p>{INTRO[view]}</p>
      </PageHeader>

      <TabRow label="Jobs or opportunities" tabs={viewTabs} />

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <TabRow
          label="Status"
          joined
          tabs={counts.map((count) => ({
            key: count.status,
            href: href(count.status, { view, from }),
            current: !draft && status === count.status,
            label: (
              <>
                <span className="sm:hidden">{count.short}</span>
                <span className="hidden sm:inline">{count.label}</span>
              </>
            ),
            count: summary[count.status],
          }))}
        />
        {/* Keyed on the applied sources, so Back (which restores this page) shows what the list really uses. */}
        <SourceMultiSelect key={from.join(',')} options={[...JOB_SOURCES]} selected={from} name="from" mode="navigate" />
      </div>

      {caughtUp ? (
        <CaughtUp
          summary={summary}
          draftsPending={everything.drafts.pending}
          noSources={noSources}
          noInstructions={noInstructions}
          agentOn={health ? health.agents.listening > 0 || health.agents.working : null}
          newestAt={newest?.items[0]?.createdAt ?? null}
          filtered={from.length > 0}
        />
      ) : (
        <div className="grid grid-cols-1 gap-2 lg:min-h-0 lg:flex-1 lg:grid-cols-12 lg:grid-rows-[minmax(0,1fr)]">
          <Module title={listTitle} aside={listCount !== null ? countWords(listCount, view) : null} className="lg:col-span-5 lg:flex lg:min-h-0 lg:flex-col">
            {list.items.length === 0 ? (
              <p className="p-3 text-[0.8125rem] text-muted">
                {draft
                  ? 'No drafts waiting. When your agent writes an application or outreach message for you to approve, it shows here.'
                  : view === 'opportunities'
                    ? status === 'new'
                      ? 'No leads to contact. Leads are teams worth reaching out to rather than job posts, such as a new project found in a chat, on a website or in an alert email. Your agent records them when your instructions ask it to.'
                      : 'No opportunities with this status yet.'
                    : 'No jobs with this status yet.'}
                {draft ? null : noSources ? (
                  <>
                    {' '}
                    <Link href="/gateway#setup" className="font-bold text-ink underline underline-offset-2">
                      Set up where jobs come from
                    </Link>
                  </>
                ) : view === 'opportunities' && status === 'new' ? (
                  <>
                    {' '}
                    <Link href="/gateway#instructions" className="font-bold text-ink underline underline-offset-2">
                      Tell your agent what leads to look for
                    </Link>
                  </>
                ) : null}
              </p>
            ) : (
              <>
                {status !== parsed.status ? (
                  <p className="border-b border-line-soft px-3 py-2 text-xs text-muted">Nothing new right now, so here is your shortlist.</p>
                ) : null}
                <ul key={paging.cursor ?? 'first'} className="scroll-panel lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
                  {list.items.map((item) => (
                    <li key={item.id}>
                      {/* In a list filtered to one status, the badge would repeat on every row. */}
                      <JobRow
                        job={item}
                        href={href(status, { view, job: item.id, from, paging, draft })}
                        scroll={false}
                        selected={selected?.id === item.id}
                        showBadge={Boolean(draft) || item.status !== status}
                      />
                    </li>
                  ))}
                </ul>
              </>
            )}
            <Pager
              label="Job pages"
              page={pageNumber(paging)}
              newerHref={(() => {
                const newer = newerPage(paging);
                return newer ? href(status, { view, job: selectedId, from, paging: newer, draft }) : null;
              })()}
              olderHref={list.nextCursor ? href(status, { view, job: selectedId, from, paging: olderPage(paging, list.nextCursor), draft }) : null}
            />
          </Module>

          <Module
            id="selected-job"
            title={view === 'opportunities' ? 'Selected lead' : 'Selected job'}
            aside={selected ? selected.status === 'new' ? 'Not decided yet' : <StatusBadge status={selected.status} kind={selected.kind} /> : null}
            className={`scroll-mt-2 lg:col-span-7 lg:flex lg:min-h-0 lg:flex-col ${selected ? 'is-active' : ''}`}
          >
            {selected ? (
              // At desktop width the whole job scrolls inside its module, so the page itself fits one screen.
              <JobDetailsPanel jobId={selected.id} chosen={selected.id === selectedId} className="scroll-panel lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
                <JobDetail job={selected} />
              </JobDetailsPanel>
            ) : (
              <p className="p-3 text-[0.8125rem] text-muted">{view === 'opportunities' ? 'Pick a lead from the list to see its details.' : 'Pick a job from the list to see its details.'}</p>
            )}
          </Module>
          {selectedId ? <RevealOnSmallScreens targetId="selected-job" selectionKey={selectedId} /> : null}
        </div>
      )}
    </div>
  );
}

/**
 * The page frame shows at once; its gateway data streams in behind this boundary, so changing a
 * filter or page shows the skeleton instead of waiting with nothing on screen.
 */
export default function JobsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <Suspense fallback={<Loading />}>
      <JobsContent searchParams={searchParams} />
    </Suspense>
  );
}
