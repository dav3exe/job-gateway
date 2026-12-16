import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { SourceIcon } from '@/components/source-icon';
import { StatusBadge } from '@/components/status-badge';
import { formatWhen } from '@/lib/format';
import { foundIn, jobCompany, jobLocation, jobTitle } from '@/lib/job-view';
import type { Job } from '@/schemas/gateway.schema';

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

interface JobRowProps {
  job: Job;
  href: string;
  /** Whether the row's badge shows: in a list filtered to one status it would repeat on every row. */
  showBadge?: boolean;
  /** This row's job is the one open beside the list. */
  selected?: boolean;
  /** false keeps the page where it is when the row only changes the selected job. */
  scroll?: boolean;
}

/**
 * One job in a list (Jobs, Home): time, title over its meta line, the status when it is not obvious,
 * and a ruled chevron box as a hint that the row opens the job (not a second control).
 */
export function JobRow({ job, href, showBadge = true, selected = false, scroll }: JobRowProps) {
  return (
    <Link
      href={href}
      scroll={scroll}
      aria-current={selected ? 'true' : undefined}
      className="row-link grid-cols-[3rem_minmax(0,1fr)_auto] items-center sm:grid-cols-[3rem_minmax(0,1fr)_auto_auto]"
    >
      <span className="num self-start pt-0.5 text-xs text-muted">{formatWhen(job.post.sentAt)}</span>
      <span className="min-w-0">
        <span className="block truncate font-bold">{jobTitle(job)}</span>
        <RowMeta job={job} />
      </span>
      {showBadge ? (
        <span className="self-start">
          <StatusBadge status={job.status} kind={job.kind} />
        </span>
      ) : (
        <span className="hidden sm:block" />
      )}
      <span aria-hidden className="hidden size-7 items-center justify-center border border-line sm:flex">
        <ChevronRight className="size-4" strokeWidth={1.5} />
      </span>
    </Link>
  );
}
