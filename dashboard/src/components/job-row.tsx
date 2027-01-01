import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { SourceIcon } from '@/components/source-icon';
import { OutcomeBadge, StatusBadge } from '@/components/status-badge';
import { formatWhen } from '@/lib/format';
import { cn } from '@/lib/utils';
import { foundIn, jobCompany, jobLocation, jobTitle } from '@/lib/job-view';
import type { Job } from '@/schemas/gateway.schema';

/** The line under a row's title: company, place, then where it was found (or, for a lead, who to contact). */
function RowMeta({ job }: { job: Job }) {
  const parts = job.kind === 'opportunity' ? [foundIn(job), job.contact] : [jobCompany(job), jobLocation(job), foundIn(job)];
  return (
    <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted">
      <SourceIcon platform={job.post.platform} className="size-3 shrink-0" />
      <span className="truncate">{parts.filter(Boolean).join(' · ')}</span>
    </span>
  );
}

interface JobRowProps {
  job: Job;
  href: string;
  /** Whether the row's badge shows: in a list filtered to one status it would repeat on every row. */
  showBadge?: boolean;
  /** The time at the left (ISO): when it was posted, unless the list is about something else, such as when you applied. */
  when?: string;
  /** This row's job is the one open beside the list. */
  selected?: boolean;
  /** false keeps the page where it is when the row only changes the selected job. */
  scroll?: boolean;
  /** It came in while the page was open. */
  arrived?: boolean;
  /** An email about it waits to be read. */
  newReply?: boolean;
}

/**
 * One job in a list (Jobs, Home): time, title over its meta line, the status when it is not obvious,
 * and a chevron as a hint that the row opens the job (not a second control).
 */
export function JobRow({ job, href, showBadge = true, when = job.post.sentAt, selected = false, scroll, arrived = false, newReply = false }: JobRowProps) {
  return (
    <Link
      href={href}
      scroll={scroll}
      aria-current={selected ? 'true' : undefined}
      className={cn('row-link grid-cols-[3rem_minmax(0,1fr)_auto] items-center sm:grid-cols-[3rem_minmax(0,1fr)_auto_auto]', arrived && 'has-arrived')}
    >
      <span className="num self-start pt-[0.1875rem] text-xs text-muted">{formatWhen(when)}</span>
      <span className="min-w-0">
        <span className="block truncate text-[0.8125rem] font-bold">{jobTitle(job)}</span>
        <RowMeta job={job} />
      </span>
      {/* An answer says more than Applied, so it takes the badge's place, also where the badge would repeat. */}
      {newReply || job.outcome || showBadge ? (
        <span className="self-center">
          {newReply ? <span className="badge badge-new">New reply</span> : job.outcome ? <OutcomeBadge outcome={job.outcome} /> : <StatusBadge status={job.status} kind={job.kind} />}
        </span>
      ) : (
        <span className="hidden sm:block" />
      )}
      <ChevronRight aria-hidden className="row-chevron hidden size-4 sm:block" strokeWidth={1.75} />
    </Link>
  );
}
