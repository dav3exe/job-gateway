import { OUTCOME_LABELS } from '@/lib/job-outcomes';
import type { JobOutcome, JobStatus } from '@/schemas/gateway.schema';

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

/** The look of the status that means the same to the owner: good news stands out, a no is quiet. */
const OUTCOME_LOOK: Record<JobOutcome, string> = { replied: 'badge-applied', interview: 'badge-shortlisted', offer: 'badge-shortlisted', not_selected: 'badge-skipped' };

/** How an application went, where its status would only say Applied. */
export function OutcomeBadge({ outcome }: { outcome: JobOutcome }) {
  return <span className={`badge ${OUTCOME_LOOK[outcome]}`}>{OUTCOME_LABELS[outcome]}</span>;
}

export function statusLabel(status: JobStatus, kind: 'job' | 'opportunity' = 'job'): string {
  return (kind === 'opportunity' ? OPPORTUNITY_LABELS[status] : undefined) ?? LABELS[status];
}
