'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { BackLink } from '@/components/back-link';
import { onOurServer, useDataSource, useJobsApi } from '@/components/data-source';
import { JobDetail } from '@/components/job-detail';
import { JobDetailsPanel } from '@/components/job-details-panel';
import { JobRow } from '@/components/job-row';
import { LoadFailed } from '@/components/load-failed';
import { Module } from '@/components/module';
import { PageHeader } from '@/components/page-header';
import { Pager } from '@/components/pager';
import type { SourcePlatform } from '@/components/source-icon';
import { SkelRows } from '@/components/skeleton';
import { SourceMultiSelect } from '@/components/source-multi-select';
import { StatusBadge } from '@/components/status-badge';
import { TabRow, type Tab } from '@/components/tab-row';
import { newerPage, olderPage, pageNumber, setPaging, type Paging } from '@/lib/paging';
import { gatewayKeys } from '@/lib/query-keys';
import { useArrivals } from '@/hooks/use-arrivals';
import { useListPlace } from '@/hooks/use-list-place';
import { useReplies } from '@/hooks/use-replies';
import { hasNoSources, openStep } from '@/lib/setup';
import { setupLinks } from '@/lib/setup-links';
import { cn } from '@/lib/utils';
import type { Job, JobStatus } from '@/schemas/gateway.schema';
import { CaughtUp } from './caught-up';
import { JOB_SOURCES } from './job-sources';
import Loading from './loading';
import { UnnamedReplies, UnnamedRepliesRow } from './unnamed-replies';

/** Jobs per page. */
const PAGE_SIZE = 15;

export type View = 'jobs' | 'opportunities';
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
  jobs: 'Pick a job to read it, then decide: shortlist it, mark it applied, or skip it.',
  opportunities: 'Teams that might need someone like you, even without a job post. Reach out, then mark each one contacted or replied.',
};


interface HrefOptions {
  view?: View;
  /** Leave the status out, so the page picks it: New, or Shortlisted when nothing is new. */
  auto?: boolean;
  job?: string | undefined;
  from?: SourcePlatform[];
  paging?: Paging;
  draft?: 'pending' | undefined;
  /** Opens the emails that name no company. */
  unnamed?: boolean;
}

/** Every link on this page keeps its state in the URL, so the minute refresh and Back keep your place. */
function href(status: JobStatus, { view = 'jobs', auto = false, job, from = [], paging = { trail: [] }, draft, unnamed = false }: HrefOptions = {}): string {
  const params = new URLSearchParams();
  setPaging(params, paging);
  if (view !== 'jobs') params.set('view', view);
  if (draft) params.set('draft', draft);
  // Always named, even New: an address without a status means "pick for me" (see JobsContent).
  else if (!auto) params.set('status', status);
  if (from.length > 0) params.set('from', from.join(','));
  if (job) params.set('job', job);
  if (unnamed) params.set('emails', 'unnamed');
  const text = params.toString();
  return text ? `/jobs?${text}` : '/jobs';
}

/** "1 job", "7 jobs", "2 leads". */
function countWords(count: number, view: View): string {
  const noun = view === 'opportunities' ? 'lead' : 'job';
  return `${String(count)} ${noun}${count === 1 ? '' : 's'}`;
}

export interface JobsAddress {
  status: JobStatus;
  view: View;
  draft: 'pending' | undefined;
  selectedId: string | undefined;
  /** The emails that name no company are open, in the place of a job. */
  unnamed: boolean;
  from: SourcePlatform[];
  paging: Paging;
  /** Opened without a status: New, or the shortlist when nothing is new (see below). */
  pickForMe: boolean;
}

/**
 * The Jobs page, read from the gateway in the browser (H4). Opened without a status (the nav tab, Home, the
 * Jobs and Opportunities tabs): New (To contact), or the shortlist when nothing is new, so the page never
 * opens on an empty list while there is work waiting (Tolu, 12 Dec 2026). A chosen status is kept.
 */
export function JobsView({ address }: { address: JobsAddress }) {
  const { view, draft, selectedId, unnamed, from, paging, pickForMe } = address;
  const api = useJobsApi();
  const source = useDataSource();
  const hosted = onOurServer(source);
  const links = setupLinks(source);
  const kind: 'job' | 'opportunity' = view === 'opportunities' ? 'opportunity' : 'job';
  const platform = from.length > 0 ? from.join(',') : undefined;
  const byApplied = !draft && address.status === 'applied';
  const listParams = {
    limit: PAGE_SIZE,
    // Drafts waiting for you are listed whatever their status and kind, matching the count that links here.
    ...(draft ? { draft } : { status: address.status, kind }),
    // Jobs you applied to are listed by when you applied, the day their rows show.
    ...(byApplied ? { sort: 'decided' as const } : {}),
    ...(paging.cursor ? { cursor: paging.cursor } : {}),
    ...(platform ? { platform } : {}),
  };
  const shortlistParams = { limit: PAGE_SIZE, status: 'shortlisted', kind, ...(platform ? { platform } : {}) } as const;
  const other: 'job' | 'opportunity' = kind === 'job' ? 'opportunity' : 'job';

  const summaryQuery = useQuery({ queryKey: gatewayKeys.summary(kind, undefined), queryFn: () => api.summary(kind) });
  const otherQuery = useQuery({ queryKey: gatewayKeys.summary(other, undefined), queryFn: () => api.summary(other) });
  const everythingQuery = useQuery({ queryKey: gatewayKeys.summary(undefined, undefined), queryFn: () => api.summary() });
  const listQuery = useQuery({ queryKey: gatewayKeys.jobList(listParams), queryFn: () => api.jobs(listParams), placeholderData: keepPreviousData });
  // A gateway older than onboarding has no such route; the setup hint is simply not shown then.
  const onboardingQuery = useQuery({ queryKey: gatewayKeys.onboarding(), queryFn: () => api.onboarding().catch(() => null) });
  const wantShortlist = pickForMe && listQuery.data?.items.length === 0 && !paging.cursor && !listQuery.isPlaceholderData;
  const shortlistQuery = useQuery({ queryKey: gatewayKeys.jobList(shortlistParams), queryFn: () => api.jobs(shortlistParams), enabled: pickForMe });
  const useShortlist = wantShortlist && (shortlistQuery.data?.items.length ?? 0) > 0;
  const status: JobStatus = useShortlist ? 'shortlisted' : address.status;
  const replies = useReplies();
  /** The unanswered email about each job, the oldest first. */
  const replyOf = new Map([...replies.matched].reverse().map((reply) => [reply.jobs[0]?.jobId ?? '', reply]));
  // Jobs with a new reply come first. With a source chosen they stay in their places, marked all the same.
  const replyIds = draft || platform ? [] : [...new Set(replies.matched.filter((reply) => reply.jobs[0]?.status === status).map((reply) => reply.jobs[0]?.jobId ?? ''))].reverse();
  const repliedQuery = useQuery({
    queryKey: gatewayKeys.replyJobs(replyIds),
    queryFn: async () => (await Promise.all(replyIds.map((id) => api.job(id).catch(() => null)))).filter((job) => job !== null),
    enabled: replyIds.length > 0,
    placeholderData: keepPreviousData,
  });
  const replied = replyIds.length > 0 ? (repliedQuery.data ?? []).filter((job) => replyIds.includes(job.id)) : [];
  const read = useShortlist ? shortlistQuery.data : listQuery.data;
  const list = read && replied.length > 0 ? { ...read, items: [...(paging.cursor ? [] : replied), ...read.items.filter((item) => !replied.some((job) => job.id === item.id))] } : read;
  /** The rows on screen are still the last tab's, or it is not known yet which list this one opens on. */
  const changing = (!useShortlist && listQuery.isPlaceholderData) || (wantShortlist && shortlistQuery.isPending);
  /** Nothing new and nothing shortlisted: next steps instead of an empty list and a blank job panel. */
  const caughtUp = view === 'jobs' && !draft && status === 'new' && list?.items.length === 0 && (!wantShortlist || shortlistQuery.isSuccess);
  const healthQuery = useQuery({ queryKey: gatewayKeys.health(), queryFn: () => api.health().catch(() => null), enabled: caughtUp });
  const newestQuery = useQuery({ queryKey: gatewayKeys.jobList({ limit: 1 }), queryFn: () => api.jobs({ limit: 1 }).catch(() => null), enabled: caughtUp });
  // A job opened by its address that is not on this page of the list (a link from Home or Agent).
  const inList = list?.items.some((item) => item.id === selectedId) ?? false;
  const selectedQuery = useQuery({
    queryKey: gatewayKeys.job(selectedId ?? ''),
    queryFn: () => api.job(selectedId ?? '').catch(() => null),
    enabled: Boolean(selectedId) && Boolean(list) && !inList,
  });

  // Another filter or page is another list: only a job that joins the one on screen has arrived.
  const arrived = useArrivals(JSON.stringify([address.status, view, draft, from, paging.cursor]), listQuery.isPlaceholderData ? [] : (listQuery.data?.items.map((item) => item.id) ?? []));

  useListPlace(unnamed ? 'unnamed' : selectedId);

  const queries = [summaryQuery, otherQuery, everythingQuery, listQuery, onboardingQuery];
  const failed = queries.find((query) => query.isError);
  if (failed) return <LoadFailed error={failed.error} onRetry={() => Promise.all(queries.map((query) => query.refetch()))} />;
  const summary = summaryQuery.data;
  const otherSummary = otherQuery.data;
  const everything = everythingQuery.data;
  // A job opened by its address waits for its own read: shown without it, the panel would pick the first row
  // and write that into the address instead.
  const selectedLoading = Boolean(selectedId) && !inList && selectedQuery.isPending;
  if (!summary || !otherSummary || !everything || !list || onboardingQuery.isPending || selectedLoading) return <Loading />;
  const onboarding = onboardingQuery.data ?? null;
  const health = healthQuery.data ?? null;
  const newest = newestQuery.data ?? null;
  /** An empty list points at the setup checklist only when there is nowhere to read jobs from. */
  const noSources = hasNoSources(onboarding);
  const noInstructions = openStep(onboarding, 'instructions') !== undefined;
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
    list.items.find((item) => item.id === selectedId) ?? (selectedId ? (selectedQuery.data ?? undefined) : undefined) ?? list.items[0];
  // Below 1024 px the list and the job are two views, as on Messages: the list until a job is picked, then only the job.
  const reading = (selectedId !== undefined || unnamed) && !caughtUp;
  /** Emails that name no company could be about any application, so they wait on top of the applied jobs. */
  const unnamedHere = view === 'jobs' && !draft && status === 'applied' && (replies.unmatched.length > 0 || unnamed);
  const waitingIn = (of: JobStatus) => new Set(replies.matched.filter((reply) => reply.jobs[0]?.status === of).map((reply) => reply.jobs[0]?.jobId)).size + (of === 'applied' ? replies.unmatched.length : 0);

  return (
    // At desktop width the two modules fill what is left of the window. The job always shows in full, so the page scrolls
    // only by what a long job needs; the list never makes it scroll (Tolu, 22 Dec 2026).
    <div className="page-shell is-fitted flex flex-col">
      <div className={reading ? 'max-lg:sr-only' : undefined}>
        <PageHeader title="Jobs" wide>
          <p>{INTRO[view]}</p>
        </PageHeader>
      </div>

      {/* One row from 1024 px, so the jobs start higher; two rows below. */}
      <div className={cn('flex flex-col gap-2.5 lg:flex-row lg:flex-wrap lg:items-center lg:gap-x-5 lg:gap-y-2.5', reading && 'max-lg:hidden')}>
        <TabRow label="Jobs or opportunities" tabs={viewTabs} />

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <TabRow
            label="Status"
            tabs={counts.filter((count) => count.status !== 'duplicate' || status === 'duplicate' || summary.duplicate > 0).map((count) => ({
              key: count.status,
              href: href(count.status, { view, from }),
              current: !draft && status === count.status,
              label: count.label,
              // A zero says nothing the empty list does not.
              count: summary[count.status] || undefined,
              alert: waitingIn(count.status),
            }))}
          />
          {/* Keyed on the applied sources, so Back (which restores this page) shows what the list really uses. */}
          {hosted ? null : <SourceMultiSelect key={from.join(',')} options={[...JOB_SOURCES]} selected={from} name="from" mode="navigate" />}
        </div>
      </div>

      {caughtUp ? (
        <CaughtUp
          summary={summary}
          draftsPending={everything.drafts.pending}
          noSources={noSources}
          noInstructions={noInstructions}
          agentOn={hosted ? openStep(onboarding, 'agent') === undefined : health ? health.agents.listening > 0 || health.agents.working : null}
          newestAt={newest?.items[0]?.createdAt ?? null}
          filtered={from.length > 0}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:flex-1 lg:grid-cols-12">
          {/* Lifted out of the flow at desktop width, so its rows never set the page's height: it is as tall as the job
              beside it, at most the window, and stays in view while a long job scrolls. */}
          <div className={cn('lg:relative lg:col-span-5', reading && 'max-lg:hidden')}>
            <div className="lg:absolute lg:inset-0">
              <Module title={listTitle} aside={listCount !== null ? countWords(listCount, view) : null} className="lg:sticky lg:top-18 lg:flex lg:max-h-[min(100%,calc(100dvh-5.5rem))] lg:flex-col">
                {unnamedHere && replies.unmatched.length > 0 ? <UnnamedRepliesRow count={replies.unmatched.length} href={href(status, { view, from, paging, unnamed: true })} selected={unnamed} /> : null}
                {list.items.length === 0 && changing ? (
                  <SkelRows count={7} />
                ) : list.items.length === 0 ? (
                  <p className="px-5 py-4 text-[0.8125rem] text-muted">
                    {draft
                      ? 'No drafts waiting. When your agent writes an application or outreach message for you to approve, it shows here.'
                      : view === 'opportunities'
                        ? status === 'new'
                          ? 'No leads to contact. A lead is a team worth reaching out to, such as a new project, even if it posted no job. Your agent records leads when your instructions ask it to.'
                          : 'No opportunities with this status yet.'
                        : 'No jobs with this status yet.'}
                    {draft ? null : noSources ? (
                      <>
                        {' '}
                        <Link href={links.setup} className="font-medium text-ink underline">
                          Set up where jobs come from
                        </Link>
                      </>
                    ) : view === 'opportunities' && status === 'new' ? (
                      <>
                        {' '}
                        <Link href={links.instructions} className="font-medium text-ink underline">
                          Tell your agent what leads to look for
                        </Link>
                      </>
                    ) : null}
                  </p>
                ) : (
                  <>
                    {status !== address.status ? (
                      <p className="border-b border-line-soft px-5 py-2.5 text-xs text-muted">Nothing new right now, so here is your shortlist.</p>
                    ) : null}
                    <ul key={paging.cursor ?? 'first'} aria-busy={changing} className={cn('scroll-panel transition-opacity duration-150 lg:min-h-0 lg:flex-1 lg:overflow-y-auto', changing && 'opacity-50')}>
                      {list.items.map((item) => (
                        <li key={item.id}>
                          {/* In a list filtered to one status, the badge would repeat on every row. */}
                          <JobRow
                            job={item}
                            href={href(status, { view, job: item.id, from, paging, draft })}
                            scroll={false}
                            when={byApplied ? (item.statusChangedAt ?? undefined) : undefined}
                            selected={!unnamed && selected?.id === item.id}
                            arrived={arrived.has(item.id)}
                            newReply={replyOf.has(item.id)}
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
            </div>
          </div>

          <div className={cn('flex min-w-0 flex-col gap-4 lg:col-span-7', reading ? 'has-arrived-page' : 'max-lg:hidden')}>
          <BackLink href={href(status, { view, from, paging, draft })} label={listTitle}>
            {!unnamed && selected && selected.status !== 'new' ? <StatusBadge status={selected.status} kind={selected.kind} /> : null}
          </BackLink>
          {unnamed ? <UnnamedReplies replies={replies.unmatched} /> : (
          <Module
            id="selected-job"
            title={view === 'opportunities' ? 'Selected lead' : 'Selected job'}
            aside={selected ? selected.status === 'new' ? 'Not decided yet' : <StatusBadge status={selected.status} kind={selected.kind} /> : null}
            className="scroll-mt-2 max-lg:[&>.module-head]:sr-only lg:flex-1"
          >
            {selected ? (
              <JobDetailsPanel jobId={selected.id} chosen={selected.id === selectedId} changing={changing}>
                {/* Another job starts afresh: its own tab, with nothing left open. */}
                <JobDetail key={selected.id} job={selected} reply={replyOf.get(selected.id)} />
              </JobDetailsPanel>
            ) : (
              <p className="px-5 py-4 text-[0.8125rem] text-muted">{view === 'opportunities' ? 'Pick a lead from the list to see its details.' : 'Pick a job from the list to see its details.'}</p>
            )}
          </Module>
          )}
          </div>
        </div>
      )}
    </div>
  );
}
