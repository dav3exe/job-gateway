import type { JobStatus } from '@/schemas/gateway.schema';

const LABELS: Record<JobStatus, string> = {
  new: 'New',
  shortlisted: 'Shortlisted',
  applied: 'Applied',
  skipped: 'Skipped',
  duplicate: 'Duplicate',
  contacted: 'Contacted',
  replied: 'Replied',
};

/** A lead to reach out to reads in outreach words: not yet contacted, or not worth contacting. */
const OPPORTUNITY_LABELS: Partial<Record<JobStatus, string>> = {
  new: 'To contact',
  skipped: 'Not interested',
};

/** Status always carries its word, never colour alone. */
export function StatusBadge({ status, kind = 'job' }: { status: JobStatus; kind?: 'job' | 'opportunity' }) {
  return <span className={`badge badge-${status}`}>{statusLabel(status, kind)}</span>;
}

export function statusLabel(status: JobStatus, kind: 'job' | 'opportunity' = 'job'): string {
  return (kind === 'opportunity' ? OPPORTUNITY_LABELS[status] : undefined) ?? LABELS[status];
}
