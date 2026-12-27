'use client';

import { keepPreviousData, queryOptions, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect } from 'react';
import { useApprovalHolds } from '@/components/approval-holds';
import { useJobsApi } from '@/components/data-source';
import { DraftPanel } from '@/components/draft-panel';
import { ExpandableText } from '@/components/expandable-text';
import { Module } from '@/components/module';
import { Pager } from '@/components/pager';
import { RetryButton } from '@/components/retry-button';
import { ScrollToHash } from '@/components/scroll-to-hash';
import { SkelRows } from '@/components/skeleton';
import { SourceIcon } from '@/components/source-icon';
import { StatusBadge } from '@/components/status-badge';
import { TabRow } from '@/components/tab-row';
import { draftClosed } from '@/lib/draft-closed';
import { formatFull } from '@/lib/format';
import type { GatewayApi } from '@/lib/gateway-core';
import { stillWaiting, withKept } from '@/lib/held-drafts';
import { shortDay } from '@/lib/job-history';
import { foundIn, jobCompany, jobLocation, jobTitle, sourceLabel } from '@/lib/job-view';
import { newerPage, olderPage, pageNumber, setPaging, type Paging } from '@/lib/paging';
import { gatewayKeys } from '@/lib/query-keys';
import type { Job } from '@/schemas/gateway.schema';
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

/** The drafts waiting for the owner: the list here, and the count on the switcher. */
export const waitingDrafts = (api: GatewayApi) =>
  queryOptions({
    queryKey: gatewayKeys.jobList({ draft: 'pending', limit: DRAFT_LIMIT }),
    queryFn: () => api.jobs({ draft: 'pending', limit: DRAFT_LIMIT }),
  });

/** The job on the Jobs page, selected (the link agreed in the redesign plan). */
function jobHref(job: Job): string {
  const params = new URLSearchParams();
  if (job.kind === 'opportunity') params.set('view', 'opportunities');
  params.set('status', job.status);
  params.set('job', job.id);
  return `/jobs?${params.toString()}`;
}

function workHref(status: Filter, paging: Paging = { trail: [] }): string {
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
 * What the agent wrote and waits to send, then what it decided. Each block keeps its own failure, so the other still
 * shows; changing the filter or page keeps the last one on screen until the next one lands.
 */
export function WorkPage({ status, paging }: { status: Filter; paging: Paging }) {
  const api = useJobsApi();
  const drafts = useQuery(waitingDrafts(api));
  const decided = useQuery({
    queryKey: gatewayKeys.decisions(status, paging.cursor),
    queryFn: () => decisionPage(api, status, paging.cursor),
    placeholderData: keepPreviousData,
  });
  const newer = newerPage(paging);

  return (
    <>
      <Drafts items={drafts.data?.items.filter((job) => !draftClosed(job)) ?? null} more={(drafts.data?.nextCursor ?? null) !== null} loading={drafts.isPending} onRetry={() => drafts.refetch()} />

      <Module title="What it decided">
        {/* The page stays where it is: only the list below changes. */}
        <TabRow
          label="Filter decisions"
          className="mx-5 my-3.5"
          tabs={FILTERS.map((filter) => ({ key: filter.label, href: workHref(filter.value), current: status === filter.value, label: filter.label }))}
        />
        {decided.isPending ? (
          <SkelRows count={8} badge />
        ) : !decided.data ? (
          <p role="alert" className="border-t border-line-soft px-5 py-4 text-[0.8125rem] text-muted">
            The decisions could not be loaded.{' '}
            <Link href={workHref(status)} className="font-medium text-ink underline">
              Open the first page
            </Link>
          </p>
        ) : decided.data.items.length === 0 ? (
          <p className="border-t border-line-soft px-5 py-4 text-[0.8125rem] text-muted">No decisions here yet. When your agent or you shortlist, apply to or skip a job, it shows here with the reason.</p>
        ) : (
          <ul>
            {decided.data.items.map((job) => (
              <Decision key={job.id} job={job} badge={status === undefined} />
            ))}
          </ul>
        )}
        <Pager
          label="Decision pages"
          page={pageNumber(paging)}
          newerHref={newer ? workHref(status, newer) : null}
          olderHref={decided.data?.nextCursor ? workHref(status, olderPage(paging, decided.data.nextCursor)) : null}
          keepScroll
        />
      </Module>
      {drafts.isPending ? null : <ScrollToHash />}
    </>
  );
}

function Drafts({ items: waiting, more, loading, onRetry }: { items: Job[] | null; more: boolean; loading: boolean; onRetry: () => Promise<unknown> }) {
  const { holds, clearApproved } = useApprovalHolds();
  useEffect(() => clearApproved, [clearApproved]);
  // A draft you just approved keeps its place, saying so, until you leave this page.
  const items = waiting ? withKept(waiting, holds) : null;
  const open = items ? stillWaiting(items, holds) : [];

  if (loading) {
    return (
      <Module title="Waiting for your approval">
        <SkelRows count={2} />
      </Module>
    );
  }
  if (items === null) {
    return (
      <Module id="approval" title="Waiting for your approval" className="scroll-mt-2">
        <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-4 text-[0.8125rem] text-muted">
          <p>The drafts waiting for your approval could not be loaded, so none are shown right now.</p>
          <RetryButton onRetry={onRetry} />
        </div>
      </Module>
    );
  }
  if (items.length === 0) {
    return (
      <p id="approval" className="scroll-mt-2 text-[0.8125rem] text-muted">
        Nothing is waiting for your approval.
      </p>
    );
  }
  // No count matches the list exactly (the summary also counts drafts on duplicates), so past one page this says only
  // that more wait.
  return (
    <Module id="approval" title="Waiting for your approval" aside={`${String(open.length)}${more ? '+' : ''} ${open.length === 1 ? 'draft' : 'drafts'}`} needsOwner={open.length > 0} className="scroll-mt-2">
      {/* One draft open at a time, so ten of them are still a short list. Only the first Approve is red. */}
      {items.map((job, index) =>
        job.draft ? (
          <DraftPanel
            key={job.id}
            jobId={job.id}
            draft={job.draft}
            variant="approval"
            quiet={index > 0}
            open={index === 0}
            keep={{ job, index }}
            hasNext={open.some((other) => other.id !== job.id)}
            forJob={{ title: jobTitle(job), href: jobHref(job), company: jobCompany(job), place: jobLocation(job), foundIn: foundIn(job), why: job.note }}
          />
        ) : null,
      )}
      {more ? <p className="border-t border-line-soft px-5 py-3 text-xs text-muted">More drafts are waiting. Approve or send back some of these to see the rest.</p> : null}
    </Module>
  );
}

/** One decision: the job, why, what was decided, when, and Undo. One line from 1024 px; below, the reason and Undo go under it. */
function Decision({ job, badge }: { job: Job; badge: boolean }) {
  const when = job.statusChangedAt;
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1.5 border-t border-line-soft px-5 py-3.5 lg:grid-cols-[minmax(0,5fr)_minmax(0,5fr)_6.5rem_4.5rem_4rem] lg:items-center lg:gap-x-5">
      <div className="min-w-0">
        <Link href={jobHref(job)} className="block truncate text-[0.8125rem] font-bold no-underline hover:underline">
          {jobTitle(job)}
        </Link>
        <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted">
          <SourceIcon platform={job.post.platform} className="size-3 shrink-0" />
          <span className="truncate">{[jobCompany(job), sourceLabel(job)].filter(Boolean).join(' · ')}</span>
          {when ? <span className="num shrink-0 lg:hidden">· {shortDay(when)}</span> : null}
        </p>
      </div>
      <div className="order-3 col-span-2 min-w-0 text-[0.8125rem] empty:hidden lg:order-none lg:col-span-1 lg:empty:block">
        {job.note ? <ExpandableText lines={2}>{job.note}</ExpandableText> : null}
      </div>
      {/* Filtered to one status, the badge would repeat on every row (DESIGN.md, Status badges). */}
      <span>{badge ? <StatusBadge status={job.status} /> : null}</span>
      <span className="hidden lg:block">
        {when ? (
          <time dateTime={when} title={formatFull(when)} className="num text-xs text-muted">
            {shortDay(when)}
          </time>
        ) : null}
      </span>
      <div className="order-4 col-span-2 lg:order-none lg:col-span-1 lg:justify-self-end">
        <UndoDecision jobId={job.id} jobTitle={jobTitle(job)} status={job.status} changedAt={when} />
      </div>
    </li>
  );
}
