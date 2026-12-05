import { Suspense } from 'react';
import Loading from './loading';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Search } from 'lucide-react';
import { z } from 'zod';
import { JobDetail } from '@/components/job-detail';
import { Module } from '@/components/module';
import { RevealOnSmallScreens } from '@/components/reveal-on-small-screens';
import { SourceMultiSelect } from '@/components/source-multi-select';
import { parseSources } from '@/lib/sources';
import type { SourcePlatform } from '@/components/source-icon';
import { Pager } from '@/components/pager';
import { newerPage, olderPage, pagingParamsSchema, readPaging, setPaging, type Paging } from '@/lib/paging';
import { SourceIcon } from '@/components/source-icon';
import { StatusBadge } from '@/components/status-badge';
import { TimeAgo } from '@/components/time-ago';
import { formatWhen } from '@/lib/format';
import { gateway } from '@/lib/gateway';
import { jobCompany, jobTitle, sourceLabel } from '@/lib/job-view';
import { jobStatusSchema, type Job, type JobStatus } from '@/schemas/gateway.schema';

export const metadata: Metadata = { title: 'Jobs · Job gateway' };

const paramsSchema = z.object({
  status: jobStatusSchema.catch('new').default('new'),
  job: z.string().max(64).optional().catch(undefined),
  from: z.string().max(60).optional().catch(undefined),
  ...pagingParamsSchema,
});

/** Jobs per page: short enough that the Selected job panel stays close below on a phone. */
const PAGE_SIZE = 15;

const COUNTS: { status: JobStatus; label: string; short: string }[] = [
  { status: 'new', label: 'New', short: 'New' },
  { status: 'shortlisted', label: 'Shortlisted', short: 'Short' },
  { status: 'applied', label: 'Applied', short: 'Applied' },
  { status: 'skipped', label: 'Skipped', short: 'Skip' },
  { status: 'duplicate', label: 'Duplicates', short: 'Dupes' },
];

const JOB_SOURCES = ['whatsapp', 'telegram', 'web', 'email'] as const;

function href(status: JobStatus, job?: string, from: SourcePlatform[] = [], paging: Paging = { trail: [] }): string {
  const params = new URLSearchParams();
  setPaging(params, paging);
  if (status !== 'new') params.set('status', status);
  if (from.length > 0) params.set('from', from.join(','));
  if (job) params.set('job', job);
  const text = params.toString();
  return text ? `/?${text}` : '/';
}

async function JobsContent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const parsed = paramsSchema.parse(await searchParams);
  const { status, job: selectedId } = parsed;
  const from = parseSources(parsed.from, JOB_SOURCES);
  const paging = readPaging(parsed);
  const [summary, list, decisions, health, newest] = await Promise.all([
    gateway.summary(),
    gateway.jobs({ status, limit: PAGE_SIZE, ...(paging.cursor ? { cursor: paging.cursor } : {}), ...(from.length > 0 ? { platform: from.join(',') } : {}) }),
    gateway.jobs({ sort: 'decided', limit: 8 }),
    gateway.health().catch(() => null),
    gateway.jobs({ limit: 1 }),
  ]);
  const selected: Job | undefined =
    list.items.find((item) => item.id === selectedId) ??
    (selectedId ? await gateway.job(selectedId).catch(() => undefined) : undefined) ??
    list.items[0];

  return (
    <div className="grid grid-cols-1 gap-2 lg:grid-cols-12">
      <h1 className="sr-only">Jobs</h1>

      <div className="grid grid-cols-5 gap-1.5 sm:gap-2 lg:col-span-8">
        {COUNTS.map((count) => (
          <Link
            key={count.status}
            href={href(count.status, undefined, from)}
            aria-current={status === count.status ? 'page' : undefined}
            className={`module block p-1.5 no-underline sm:p-2 ${status === count.status ? 'is-active' : ''}`}
          >
            <span className="flex items-center gap-1 text-[0.6875rem] font-bold sm:gap-1.5 sm:text-xs">
              <span aria-hidden className={`h-3 w-1 shrink-0 ${count.status === 'new' ? 'bg-red' : 'bg-ink'}`} />
              <span className="sm:hidden">{count.short}</span>
              <span className="hidden sm:inline">{count.label}</span>
            </span>
            <span className={`num mt-1 block text-xl font-bold sm:text-2xl ${count.status === 'new' && summary.new > 0 ? 'text-red' : ''}`}>{summary[count.status]}</span>
          </Link>
        ))}
      </div>

      <Module title="Gateway" className="lg:col-span-4" action={{ href: '/gateway', label: 'Details' }}>
        <dl className="grid grid-cols-[8rem_1fr] gap-x-2 gap-y-0.5 p-2 text-[0.8125rem]">
          {health?.whatsapp !== 'open' ? (
            <>
              <dt className="text-muted">WhatsApp</dt>
              <dd className="font-bold text-red">{health ? health.whatsapp.replace('_', ' ') : 'Gateway not running'}</dd>
            </>
          ) : null}
          <dt className="text-muted">Last job found</dt>
          <dd className="num"><TimeAgo iso={newest.items[0]?.createdAt ?? null} /></dd>
          <dt className="text-muted">Agent last decided</dt>
          <dd className="num"><TimeAgo iso={decisions.items[0]?.statusChangedAt ?? null} /></dd>
          <dt className="text-muted">Jobs stored</dt>
          <dd className="num">
            {summary.new + summary.shortlisted + summary.applied + summary.skipped} jobs, {summary.duplicate} reposts
          </dd>
        </dl>
      </Module>

      <Module title={`${COUNTS.find((count) => count.status === status)?.label ?? 'New'} jobs`} className="lg:col-span-5 lg:row-span-2">
        <div className="border-b border-line-soft px-2.5 py-1.5">
          <SourceMultiSelect options={[...JOB_SOURCES]} selected={from} name="from" mode="navigate" />
        </div>
        {list.items.length === 0 ? (
          <p className="p-3 text-[0.8125rem] text-muted">
            {status === 'new'
              ? 'Nothing new. New posts from the job group and jobs you forward appear here within seconds.'
              : 'No jobs with this status yet.'}
          </p>
        ) : (
          <ul key={paging.cursor ?? 'first'} className="scroll-panel lg:max-h-[calc(100dvh-13rem)] lg:overflow-y-auto">
            {list.items.map((item) => (
              <li key={item.id}>
                <Link href={href(status, item.id, from, paging)} scroll={false} aria-current={selected?.id === item.id ? 'true' : undefined} className="row-link grid-cols-[3rem_1fr_auto]">
                  <span className="num pt-0.5 text-xs text-muted">{formatWhen(item.post.sentAt)}</span>
                  <span className="min-w-0">
                    <span className="block truncate font-bold">{jobTitle(item)}</span>
                    <span className="flex items-center gap-1 truncate text-xs text-muted">
                      <SourceIcon platform={item.post.platform} className="size-3" />
                      {[jobCompany(item), sourceLabel(item), item.post.emails[0] ?? (item.post.links.length > 0 ? 'link' : null)].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  {/* In a list filtered to one status, the badge would repeat on every row. */}
                  {item.status !== status ? (
                    <span className="self-start">
                      <StatusBadge status={item.status} />
                    </span>
                  ) : null}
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
            return newer ? href(status, selectedId, from, newer) : null;
          })()}
          olderHref={list.nextCursor ? href(status, selectedId, from, olderPage(paging, list.nextCursor)) : null}
        />
      </Module>

      <Module id="selected-job" title="Selected job" className={`scroll-mt-2 lg:col-span-4 lg:row-span-2 ${selected ? 'is-active' : ''}`}>
        {selected ? <JobDetail job={selected} /> : <p className="p-3 text-[0.8125rem] text-muted">Pick a job from the list to see its details.</p>}
      </Module>
      {selectedId ? <RevealOnSmallScreens targetId="selected-job" selectionKey={selectedId} /> : null}

      <div className="flex flex-col gap-2 lg:col-span-3 lg:row-span-2">
        <Module title="Agent decisions" action={{ href: '/agent', label: 'All' }}>
          {decisions.items.length === 0 ? (
            <p className="p-3 text-[0.8125rem] text-muted">The agent has not decided anything yet.</p>
          ) : (
            <ul>
              {decisions.items.map((item) => (
                <li key={item.id} className="border-b border-line-soft px-2.5 py-2 text-xs last:border-b-0">
                  <div className="flex items-center gap-2">
                    <span className="num text-muted">{item.statusChangedAt ? formatWhen(item.statusChangedAt) : ''}</span>
                    <Link href={href(item.status, item.id)} className="min-w-0 truncate font-bold">
                      {jobTitle(item)}
                    </Link>
                    <span className="ml-auto shrink-0">
                      <StatusBadge status={item.status} />
                    </span>
                  </div>
                  {item.note ? <p className="mt-1 line-clamp-2 text-muted">{item.note}</p> : null}
                </li>
              ))}
            </ul>
          )}
        </Module>

        <Module title="Search">
          <form action="/search" className="flex gap-1.5 p-2" role="search">
            <label htmlFor="quick-search" className="sr-only">
              Search posts by meaning
            </label>
            <input id="quick-search" name="q" type="search" placeholder="e.g. remote backend roles" className="field" />
            <button type="submit" className="btn" aria-label="Search">
              <Search aria-hidden size={16} strokeWidth={1.5} />
            </button>
          </form>
        </Module>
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
