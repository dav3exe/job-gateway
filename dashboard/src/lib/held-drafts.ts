import type { DraftEditInput } from '@/schemas/draft.schema';
import type { Job } from '@/schemas/gateway.schema';

export interface Hold {
  version: number;
  /** holding: can be undone; sending: the approval is on its way; failed: it was refused. */
  state: 'holding' | 'sending' | 'approved' | 'failed';
  until: number;
  edits: DraftEditInput | undefined;
  message?: string;
  /** The Agent page's row, kept on screen after the draft leaves the waiting list. */
  keep?: { job: Job; index: number } | undefined;
}

export type HoldMap = Readonly<Record<string, Hold>>;

/** The waiting list, with each draft you just approved still in its place. */
export function withKept(waiting: readonly Job[], holds: HoldMap): Job[] {
  const items = [...waiting];
  const kept = Object.values(holds).flatMap((hold) => (hold.keep ? [hold.keep] : []));
  for (const { job, index } of kept.sort((a, b) => a.index - b.index)) {
    if (!items.some((item) => item.id === job.id)) items.splice(index, 0, job);
  }
  return items;
}

/** Those still waiting for your decision: not counting down, and not just approved (a newer version waits again). */
export function stillWaiting(items: readonly Job[], holds: HoldMap): Job[] {
  return items.filter((job) => {
    const hold = holds[job.id];
    return !hold || hold.state === 'failed' || (hold.state === 'approved' && job.draft?.version !== hold.version);
  });
}
