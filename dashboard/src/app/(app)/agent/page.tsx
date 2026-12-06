import { Suspense } from 'react';
import Loading from '../loading';
import type { Metadata } from 'next';
import Link from 'next/link';
import { z } from 'zod';
import { Module } from '@/components/module';
import { StatusBadge } from '@/components/status-badge';
import { formatFull } from '@/lib/format';
import { gateway } from '@/lib/gateway';
import { SourceIcon } from '@/components/source-icon';
import { jobTitle, sourceLabel } from '@/lib/job-view';

export const metadata: Metadata = { title: 'Agent decisions · Job gateway' };

const FILTERS = [
  { value: undefined, label: 'All decided' },
  { value: 'applied', label: 'Applied' },
  { value: 'shortlisted', label: 'Shortlisted' },
  { value: 'skipped', label: 'Skipped' },
] as const;

/**
 * The table needs about 48 rem (time, job, status and a readable note side by side). In a narrower box
 * (a phone) each decision stacks instead: time at the left and status at the top right, then the job, then the note
 * across the full width, so nothing sits off screen. The box is a size container, so this follows the
 * table's own width, and relative, so nothing positioned inside it can widen the page.
 */
const STACK = {
  box: '@container relative',
  table: 'w-full border-collapse text-[0.8125rem] @max-3xl:block',
  head: '@max-3xl:hidden',
  body: '@max-3xl:block',
  row: 'border-b border-line-soft align-top last:border-b-0 @max-3xl:grid @max-3xl:grid-cols-[minmax(0,1fr)_auto] @max-3xl:items-center @max-3xl:gap-x-2 @max-3xl:gap-y-1 @max-3xl:px-2.5 @max-3xl:py-2',
  cell: 'px-2.5 py-2 @max-3xl:p-0',
} as const;

const paramsSchema = z.object({ status: z.enum(['applied', 'shortlisted', 'skipped']).optional().catch(undefined) });

async function AgentContent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { status } = paramsSchema.parse(await searchParams);
  const decided = await gateway.jobs({ sort: 'decided', status, limit: 200 });

  return (
    <div className="flex flex-col gap-2">
      <h1 className="sr-only">Agent decisions</h1>
      <nav aria-label="Filter decisions" className="flex flex-wrap gap-1">
        {FILTERS.map((filter) => (
          <Link key={filter.label} href={filter.value ? `/agent?status=${filter.value}` : '/agent'} aria-current={status === filter.value ? 'page' : undefined} className="filter-tab">
            {filter.label}
          </Link>
        ))}
      </nav>
      <Module title={`Decisions, most recent first (${String(decided.items.length)})`}>
        {decided.items.length === 0 ? (
          <p className="p-3 text-[0.8125rem] text-muted">No decisions here yet. When the agent or you change a job&apos;s status, it shows up here with its note.</p>
        ) : (
          <div className={STACK.box}>
            <table className={STACK.table}>
              <thead className={STACK.head}>
                <tr className="border-b border-line text-left text-xs text-muted">
                  <th scope="col" className="px-2.5 py-1.5 font-bold">Decided</th>
                  <th scope="col" className="px-2.5 py-1.5 font-bold">Job</th>
                  <th scope="col" className="px-2.5 py-1.5 font-bold">Status</th>
                  <th scope="col" className="px-2.5 py-1.5 font-bold">Note</th>
                </tr>
              </thead>
              <tbody className={STACK.body}>
                {decided.items.map((job) => (
                  <tr key={job.id} className={STACK.row}>
                    <td className={`num ${STACK.cell} whitespace-nowrap text-xs text-muted @max-3xl:order-1`}>{job.statusChangedAt ? formatFull(job.statusChangedAt) : ''}</td>
                    <td className={`${STACK.cell} @3xl:max-w-[24rem] @max-3xl:order-3 @max-3xl:col-span-2`}>
                      <Link href={`/?status=${job.status}&job=${job.id}`} className="font-bold">
                        {jobTitle(job)}
                      </Link>
                      <span className="flex items-center gap-1 text-xs text-muted"><SourceIcon platform={job.post.platform} className="size-3" />{sourceLabel(job)}</span>
                    </td>
                    <td className={`${STACK.cell} @max-3xl:order-2 @max-3xl:justify-self-end`}>
                      <StatusBadge status={job.status} />
                    </td>
                    <td className={`${STACK.cell} text-muted @max-3xl:order-4 @max-3xl:col-span-2`}>{job.note ?? 'No note'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Module>
    </div>
  );
}

/**
 * The page frame shows at once; its gateway data streams in behind this boundary, so changing a
 * filter or page shows the skeleton instead of waiting with nothing on screen.
 */
export default function AgentPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <Suspense fallback={<Loading />}>
      <AgentContent searchParams={searchParams} />
    </Suspense>
  );
}
