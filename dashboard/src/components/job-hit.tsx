import Link from 'next/link';
import { formatFull } from '@/lib/format';
import { jobCompany, jobTitle, sourceLabel } from '@/lib/job-view';
import type { Job } from '@/schemas/gateway.schema';
import { SourceIcon } from './source-icon';
import { StatusBadge } from './status-badge';

/** A website or email job found by search, linking to it on the Jobs page. */
export function JobHit({ job, score }: { job: Job; score: number }) {
  const status = job.status === 'new' ? '' : `status=${job.status}&`;
  return (
    <article className="border-b border-line-soft px-3 py-2.5 last:border-b-0">
      <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted">
        <span className="num">{formatFull(job.post.sentAt)}</span>
        <span className="inline-flex items-center gap-1">
          · <SourceIcon platform={job.post.platform} className="size-3" /> {sourceLabel(job)}
        </span>
        <span className="num ml-auto font-bold text-ink">match {score.toFixed(2)}</span>
      </div>
      <div className="mt-1 flex items-start gap-2">
        <Link href={`/?${status}job=${encodeURIComponent(job.id)}`} className="text-[0.8125rem] font-bold underline">
          {jobTitle(job)}
        </Link>
        <span className="ml-auto shrink-0">
          <StatusBadge status={job.status} />
        </span>
      </div>
      {jobCompany(job) ? <p className="text-xs text-muted">{jobCompany(job)}</p> : null}
      {job.post.text ? <p className="mt-1 line-clamp-3 text-[0.8125rem] whitespace-pre-line">{job.post.text}</p> : null}
    </article>
  );
}
