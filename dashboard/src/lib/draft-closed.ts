import type { Job } from '@/schemas/gateway.schema';
import { isDraftClosed } from '@/shared/draft-rules';

/** What to say about a draft they applied (or wrote) without, or null while the draft is open. */
export function draftClosed(job: Pick<Job, 'status' | 'statusChangedAt' | 'draft'>): string | null {
  if (!job.draft || job.draft.status === 'sent' || !isDraftClosed(job, job.draft.updatedAt)) return null;
  return job.status === 'contacted' ? 'You’ve already contacted them, so this draft is closed.' : 'You’ve already applied, so this draft is closed.';
}
