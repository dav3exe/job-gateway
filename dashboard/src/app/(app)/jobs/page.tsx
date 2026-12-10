import { Suspense } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { z } from 'zod';
import { JobDetail } from '@/components/job-detail';
import { Module } from '@/components/module';
import { Pager } from '@/components/pager';
import { RevealOnSmallScreens } from '@/components/reveal-on-small-screens';
import { SourceIcon, type SourcePlatform } from '@/components/source-icon';
import { SourceMultiSelect } from '@/components/source-multi-select';
import { StatusBadge } from '@/components/status-badge';
import { formatWhen } from '@/lib/format';
import { gateway } from '@/lib/gateway';
import { foundIn, jobCompany, jobLocation, jobTitle } from '@/lib/job-view';
import { newerPage, olderPage, pagingParamsSchema, readPaging, setPaging, type Paging } from '@/lib/paging';
import { parseSources } from '@/lib/sources';
import { jobStatusSchema, type Job, type JobStatus } from '@/schemas/gateway.schema';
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

interface HrefOptions {
  view?: View;
  job?: string | undefined;
  from?: SourcePlatform[];
  paging?: Paging;
  draft?: 'pending' | undefined;
}

/** Every link on this page keeps its state in the URL, so the minute refresh and Back keep your place. */
function href(status: JobStatus, { view = 'jobs', job, from = [], paging = { trail: [] }, draft }: HrefOptions = {}): string {
  const params = new URLSearchParams();
  setPaging(params, paging);
  if (view !== 'jobs') params.set('view', view);
  if (draft) params.set('draft', draft);
  else if (status !== 'new') params.set('status', status);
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

/** The line under a row's title: company, place, then where it was found (or, for a lead, who to contact). */
function RowMeta({ job }: { job: Job }) {
  const parts = job.kind === 'opportunity' ? [foundIn(job), job.contact] : [jobCompany(job), jobLocation(job), foundIn(job)];
  return (
    <span className="flex min-w-0 items-center gap-1 text-xs text-muted">
      <SourceIcon platform={job.post.platform} className="size-3 shrink-0" />
      <span className="truncate">{parts.filter(Boolean).join(' · ')}</span>
    </span>
  );
}

async function JobsContent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const parsed = paramsSchema.parse(await searchParams);
  const { status, view, draft, job: selectedId } = parsed;
  const kind = view === 'opportunities' ? 'opportunity' : 'job';
  const from = parseSources(parsed.from, JOB_SOURCES);
  const paging = readPaging(parsed);
  const [summary, otherSummary, everything, list, onboarding] = await Promise.all([
    gateway.summary(kind),
    gateway.summary(kind === 'job' ? 'opportunity' : 'job'),
    gateway.summary(),
    gateway.jobs({
      limit: PAGE_SIZE,
      // Drafts waiting for you are listed whatever their status and kind, matching the count that links here.
      ...(draft ? { draft } : { status, kind }),
      ...(paging.cursor ? { cursor: paging.cursor } : {}),
      ...(from.length > 0 ? { platform: from.join(',') } : {}),
    }),
    // A gateway older than onboarding has no such route; the setup hint is simply not shown then.
    gateway.onboarding().catch(() => null),
  ]);
  /** Setup is not finished: an empty list points at the checklist on the Gateway page. */
  const setupLeft = onboarding !== null && onboarding.done < onboarding.required;
  const counts = COUNTS[view];
  const current = counts.find((count) => count.status === status) ?? counts[0];
  const total = (s: typeof summary) => s.new + s.shortlisted + s.applied + s.skipped + s.contacted + s.replied;
  const views: { view: View; label: string; count: number }[] = [
    { view: 'jobs', label: 'Jobs', count: total(kind === 'job' ? summary : otherSummary) },
    { view: 'opportunities', label: 'Opportunities', count: total(kind === 'opportunity' ? summary : otherSummary) },
  ];
  const listTitle = draft
    ? 'Drafts waiting for you'
    : view === 'opportunities'
      ? status === 'new'
        ? 'Leads to reach out to'
        : `${current?.label ?? 'To contact'} leads`
      : `${current?.label ?? 'New'} jobs`;
  // The count in the list's head is exact only without a source filter (the summary counts every source).
  const listCount = draft ? everything.drafts.pending : from.length === 0 ? summary[status] : null;
  const selected: Job | undefined =
    list.items.find((item) => item.id === selectedId) ??
    (selectedId ? await gateway.job(selectedId).catch(() => undefined) : undefined) ??
    list.items[0];

  return (
    <div className="page-wide flex flex-col gap-2">
      <header className="px-1 pt-2 pb-1">
        <h1 className="text-2xl leading-tight font-bold">Jobs</h1>
        <p className="mt-1 max-w-prose text-sm text-muted">{INTRO[view]}</p>
      </header>

      <nav aria-label="Jobs or opportunities" className="flex flex-wrap gap-1.5">
        <span className="flex">
          {views.map((option) => (
            <Link
              key={option.view}
              href={href('new', { view: option.view, from })}
              aria-current={view === option.view && !draft ? 'page' : undefined}
              className="filter-tab -ml-px first:ml-0"
            >
              {option.label} <span className="num">{option.count}</span>
            </Link>
          ))}
        </span>
        {everything.drafts.pending > 0 ? (
          <Link href={href('new', { view, from, draft: 'pending' })} aria-current={draft ? 'page' : undefined} className="filter-tab">
            Drafts to approve <span className="num">{everything.drafts.pending}</span>
          </Link>
        ) : null}
      </nav>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <nav aria-label="Status" className="flex flex-wrap">
          {counts.map((count) => (
            <Link
              key={count.status}
              href={href(count.status, { view, from })}
              aria-current={!draft && status === count.status ? 'page' : undefined}
              className="filter-tab -ml-px first:ml-0"
            >
              <span className="sm:hidden">{count.short}</span>
              <span className="hidden sm:inline">{count.label}</span> <span className="num">{summary[count.status]}</span>
            </Link>
          ))}
        </nav>
        <SourceMultiSelect options={[...JOB_SOURCES]} selected={from} name="from" mode="navigate" />
      </div>

      <div className="grid grid-cols-1 gap-2 lg:grid-cols-12">
        <Module title={listTitle} aside={listCount !== null ? countWords(listCount, view) : null} className="lg:col-span-5">
          {list.items.length === 0 ? (
            <p className="p-3 text-[0.8125rem] text-muted">
              {draft
                ? 'No drafts waiting. When your agent writes an application or outreach message for you to approve, it shows here.'
                : view === 'opportunities'
                  ? status === 'new'
                    ? 'No leads to contact. Your agent records them here, for example new projects from a channel your instructions point it to.'
                    : 'No opportunities with this status yet.'
                  : status === 'new'
                    ? 'No new jobs. Job posts from the chats you watch, your alert email inboxes and the job sites your agent sweeps appear here within seconds. Choose those on the Sources page.'
                    : 'No jobs with this status yet.'}
              {setupLeft && !draft ? (
                <>
                  {' '}
                  <Link href="/gateway#setup" className="font-bold text-ink underline underline-offset-2">
                    Start by setting up your gateway
                  </Link>
                </>
              ) : null}
            </p>
          ) : (
            <ul key={paging.cursor ?? 'first'} className="scroll-panel lg:max-h-[calc(100dvh-19rem)] lg:overflow-y-auto">
              {list.items.map((item) => (
                <li key={item.id}>
                  <Link
                    href={href(status, { view, job: item.id, from, paging, draft })}
                    scroll={false}
                    aria-current={selected?.id === item.id ? 'true' : undefined}
                    className="row-link grid-cols-[3rem_minmax(0,1fr)_auto] items-center sm:grid-cols-[3rem_minmax(0,1fr)_auto_auto]"
                  >
                    <span className="num self-start pt-0.5 text-xs text-muted">{formatWhen(item.post.sentAt)}</span>
                    <span className="min-w-0">
                      <span className="block truncate font-bold">{jobTitle(item)}</span>
                      <RowMeta job={item} />
                    </span>
                    {/* In a list filtered to one status, the badge would repeat on every row. */}
                    {draft || item.status !== status ? (
                      <span className="self-start">
                        <StatusBadge status={item.status} kind={item.kind} />
                      </span>
                    ) : (
                      <span className="hidden sm:block" />
                    )}
                    <span aria-hidden className="hidden size-7 items-center justify-center border border-line sm:flex">
                      <ChevronRight className="size-4" strokeWidth={1.5} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <Pager
            label="Job pages"
            page={paging.trail.length + 1}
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
          className={`scroll-mt-2 lg:col-span-7 ${selected ? 'is-active' : ''}`}
        >
          {selected ? (
            // At desktop width the whole job scrolls inside its module, so the page itself fits one screen.
            <div tabIndex={0} role="region" aria-label="Job details" className="scroll-panel lg:max-h-[calc(100dvh-16rem)] lg:overflow-y-auto">
              <JobDetail job={selected} />
            </div>
          ) : (
            <p className="p-3 text-[0.8125rem] text-muted">Pick a job from the list to see its details.</p>
          )}
        </Module>
        {selectedId ? <RevealOnSmallScreens targetId="selected-job" selectionKey={selectedId} /> : null}
      </div>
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
