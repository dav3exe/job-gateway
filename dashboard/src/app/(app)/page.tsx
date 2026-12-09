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
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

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

const JOB_SOURCES = ['whatsapp', 'telegram', 'web', 'email'] as const;

interface HrefOptions {
  view?: View;
  job?: string | undefined;
  from?: SourcePlatform[];
  paging?: Paging;
  draft?: 'pending' | undefined;
}

function href(status: JobStatus, { view = 'jobs', job, from = [], paging = { trail: [] }, draft }: HrefOptions = {}): string {
  const params = new URLSearchParams();
  setPaging(params, paging);
  if (view !== 'jobs') params.set('view', view);
  if (draft) params.set('draft', draft);
  else if (status !== 'new') params.set('status', status);
  if (from.length > 0) params.set('from', from.join(','));
  if (job) params.set('job', job);
  const text = params.toString();
  return text ? `/?${text}` : '/';
}

const viewOf = (job: Job): View => (job.kind === 'opportunity' ? 'opportunities' : 'jobs');

async function JobsContent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const parsed = paramsSchema.parse(await searchParams);
  const { status, view, draft, job: selectedId } = parsed;
  const kind = view === 'opportunities' ? 'opportunity' : 'job';
  const from = parseSources(parsed.from, JOB_SOURCES);
  const paging = readPaging(parsed);
  const [summary, otherSummary, everything, list, decisions, health, newest, onboarding] = await Promise.all([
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
    gateway.jobs({ sort: 'decided', limit: 8 }),
    gateway.health().catch(() => null),
    gateway.jobs({ limit: 1 }),
    // A gateway older than onboarding has no such route; the checklist is simply not shown then.
    gateway.onboarding().catch(() => null),
  ]);
  /** Setup is not finished: an empty list points at the checklist on the Gateway page. */
  const setupLeft = onboarding !== null && onboarding.done < onboarding.required;
  const counts = COUNTS[view];
  const listTitle = draft ? 'Drafts waiting for you' : `${counts.find((count) => count.status === status)?.label ?? 'New'} ${view === 'opportunities' ? 'opportunities' : 'jobs'}`;
  const views: { view: View; label: string; drafts: number }[] = [
    { view: 'jobs', label: 'Jobs', drafts: (kind === 'job' ? summary : otherSummary).drafts.pending },
    { view: 'opportunities', label: 'Opportunities', drafts: (kind === 'opportunity' ? summary : otherSummary).drafts.pending },
  ];
  const selected: Job | undefined =
    list.items.find((item) => item.id === selectedId) ??
    (selectedId ? await gateway.job(selectedId).catch(() => undefined) : undefined) ??
    list.items[0];

  return (
    <div className="grid grid-cols-1 gap-2 lg:grid-cols-12">
      <h1 className="sr-only">Jobs</h1>

      <div className="grid grid-cols-5 gap-1.5 sm:gap-2 lg:col-span-8">
        {counts.map((count) => (
          <Link
            key={count.status}
            href={href(count.status, { view, from })}
            aria-current={!draft && status === count.status ? 'page' : undefined}
            className={`module block p-1.5 no-underline sm:p-2 ${!draft && status === count.status ? 'is-active' : ''}`}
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
          <dt className="text-muted">Drafts to approve</dt>
          <dd className="num">
            {everything.drafts.pending > 0 ? (
              <Link href={href('new', { view, draft: 'pending' })} className="font-bold underline">
                {everything.drafts.pending} waiting for you
              </Link>
            ) : (
              'None waiting'
            )}
          </dd>
          <dt className="text-muted">Jobs stored</dt>
          <dd className="num">
            {everything.new + everything.shortlisted + everything.applied + everything.skipped + everything.contacted + everything.replied} jobs, {everything.duplicate} reposts
          </dd>
        </dl>
      </Module>

      <Module title={listTitle} className="lg:col-span-5 lg:row-span-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line-soft px-2.5 py-1.5">
          <nav aria-label="Jobs or opportunities" className="flex">
            {views.map((option) => (
              <Link
                key={option.view}
                href={href('new', { view: option.view, from })}
                aria-current={view === option.view && !draft ? 'page' : undefined}
                className="filter-tab -ml-px first:ml-0"
              >
                {option.label}
                {option.drafts > 0 ? <span className="num"> · {option.drafts} to approve</span> : null}
              </Link>
            ))}
          </nav>
          <SourceMultiSelect options={[...JOB_SOURCES]} selected={from} name="from" mode="navigate" />
        </div>
        {list.items.length === 0 ? (
          <p className="p-3 text-[0.8125rem] text-muted">
            {draft
              ? 'No drafts waiting. When your agent writes an application or outreach message for you to approve, it shows here.'
              : view === 'opportunities'
                ? status === 'new'
                  ? 'No leads to contact. Your agent records them here, for example new projects from a channel your instructions point it to.'
                  : 'No opportunities with this status yet.'
                : status === 'new'
                  ? 'Nothing new. Job posts from the chats you watch, your alert email inboxes and the job sites your agent sweeps appear here within seconds. Choose those on the Sources page.'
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
          <ul key={paging.cursor ?? 'first'} className="scroll-panel lg:max-h-[calc(100dvh-13rem)] lg:overflow-y-auto">
            {list.items.map((item) => (
              <li key={item.id}>
                <Link href={href(status, { view, job: item.id, from, paging, draft })} scroll={false} aria-current={selected?.id === item.id ? 'true' : undefined} className="row-link grid-cols-[3rem_1fr_auto]">
                  <span className="num pt-0.5 text-xs text-muted">{formatWhen(item.post.sentAt)}</span>
                  <span className="min-w-0">
                    <span className="block truncate font-bold">{jobTitle(item)}</span>
                    <span className="flex items-center gap-1 truncate text-xs text-muted">
                      <SourceIcon platform={item.post.platform} className="size-3" />
                      {[jobCompany(item), sourceLabel(item), item.post.emails[0] ?? (item.post.links.length > 0 ? 'link' : null)].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  {/* In a list filtered to one status, the badge would repeat on every row. */}
                  {draft || item.status !== status ? (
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
            return newer ? href(status, { view, job: selectedId, from, paging: newer, draft }) : null;
          })()}
          olderHref={list.nextCursor ? href(status, { view, job: selectedId, from, paging: olderPage(paging, list.nextCursor), draft }) : null}
        />
      </Module>

      <Module id="selected-job" title="Selected job" className={`scroll-mt-2 lg:col-span-4 lg:row-span-2 ${selected ? 'is-active' : ''}`}>
        {selected ? <JobDetail job={selected} /> : <p className="p-3 text-[0.8125rem] text-muted">Pick a job from the list to see its details.</p>}
      </Module>
      {selectedId ? <RevealOnSmallScreens targetId="selected-job" selectionKey={selectedId} /> : null}

      <div className="flex flex-col gap-2 lg:col-span-3 lg:row-span-2">
        <Module title="Agent decisions" action={{ href: '/agent', label: 'All' }}>
          {decisions.items.length === 0 ? (
            <p className="p-3 text-[0.8125rem] text-muted">
              Your agent has not decided anything yet. Once it is running, each job it shortlists or skips shows here with its reason.{' '}
              <Link href="/gateway#agent" className="underline underline-offset-2">How to start it</Link>
            </p>
          ) : (
            <ul>
              {decisions.items.map((item) => (
                <li key={item.id} className="border-b border-line-soft px-2.5 py-2 text-xs last:border-b-0">
                  <div className="flex items-center gap-2">
                    <span className="num text-muted">{item.statusChangedAt ? formatWhen(item.statusChangedAt) : ''}</span>
                    <Link href={href(item.status, { view: viewOf(item), job: item.id })} className="min-w-0 truncate font-bold">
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
            <Label htmlFor="quick-search" className="sr-only">
              Search posts by meaning
            </Label>
            <Input id="quick-search" name="q" type="search" placeholder="e.g. remote backend roles" />
            <Button type="submit" aria-label="Search">
              <Search aria-hidden size={16} strokeWidth={1.5} />
            </Button>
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
