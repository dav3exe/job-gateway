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
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[0.8125rem]">
              <thead>
                <tr className="border-b border-line text-left text-xs text-muted">
                  <th scope="col" className="px-2.5 py-1.5 font-bold">Decided</th>
                  <th scope="col" className="px-2.5 py-1.5 font-bold">Job</th>
                  <th scope="col" className="px-2.5 py-1.5 font-bold">Status</th>
                  <th scope="col" className="px-2.5 py-1.5 font-bold">Note</th>
                </tr>
              </thead>
              <tbody>
                {decided.items.map((job) => (
                  <tr key={job.id} className="border-b border-line-soft align-top last:border-b-0">
                    <td className="num px-2.5 py-2 whitespace-nowrap text-xs text-muted">{job.statusChangedAt ? formatFull(job.statusChangedAt) : ''}</td>
                    <td className="max-w-[24rem] px-2.5 py-2">
                      <Link href={`/?status=${job.status}&job=${job.id}`} className="font-bold">
                        {jobTitle(job)}
                      </Link>
                      <span className="flex items-center gap-1 text-xs text-muted"><SourceIcon platform={job.post.platform} className="size-3" />{sourceLabel(job)}</span>
                    </td>
                    <td className="px-2.5 py-2">
                      <StatusBadge status={job.status} />
                    </td>
                    <td className="px-2.5 py-2 text-muted">{job.note ?? 'No note'}</td>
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
