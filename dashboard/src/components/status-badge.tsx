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

/** Status always carries its word, never colour alone. */
export function StatusBadge({ status }: { status: JobStatus }) {
  return <span className={`badge badge-${status}`}>{LABELS[status]}</span>;
}

export function statusLabel(status: JobStatus): string {
  return LABELS[status];
}
