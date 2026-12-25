// Copied from src/lib/draft-rules.ts by scripts/copy-shared.mjs. Edit it there.
/**
 * Statuses that say the owner already applied or wrote to them. Not "replied": a draft waiting on someone who
 * answered is most likely the answer back.
 */
export const DRAFT_CLOSING_STATUSES = ['applied', 'contacted'];

/** Why the owner cannot approve or send back a closed draft. */
export const DRAFT_CLOSED_MESSAGE =
  'This job is already marked as applied or contacted, so its draft is closed. To use the draft, change the job back to Shortlisted first.';

/**
 * A draft written before the owner applied has nothing left to wait for: they applied without it. It is worked out
 * from the job, not stored, so putting the job back opens the draft again, and a message written after applying (a
 * follow-up) waits for the owner as usual.
 */
export function isDraftClosed(job: { status: string; statusChangedAt: Date | string | null }, draftUpdatedAt: Date | string | null): boolean {
  if (!DRAFT_CLOSING_STATUSES.includes(job.status) || !job.statusChangedAt || !draftUpdatedAt) return false;
  return new Date(draftUpdatedAt).getTime() <= new Date(job.statusChangedAt).getTime();
}
