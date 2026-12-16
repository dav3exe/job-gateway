// Copied from src/lib/sweep.ts by scripts/copy-shared.mjs. Edit it there.
/**
 * When a website source should next be swept by an agent, and how it stands now. Pure, so the API,
 * the scheduler and the tests share one rule.
 */

/** The intervals the owner can pick, in hours. */
export const SWEEP_HOURS = [1, 3, 6, 12, 24, 48] as const;
export const DEFAULT_SWEEP_HOURS = 6;

/** How long a due site waits for an agent before it counts as overdue. */
export const SWEEP_GRACE_MS = 60 * 60_000;

/**
 * paused: switched off. needs_you: the agent's last check said it needs the owner (login, blocked).
 * never: no agent has swept it yet. due: time to sweep (or the owner pressed Sweep now).
 * overdue: due for over an hour with no sweep. scheduled: swept recently; next sweep at nextDueAt.
 */
export type SweepState = 'paused' | 'needs_you' | 'never' | 'due' | 'overdue' | 'scheduled';

export interface SweepInfo {
  state: SweepState;
  everyHours: number;
  /** When the next sweep is due; null when paused. In the past when due, overdue or never swept. */
  nextDueAt: string | null;
  /** Minutes past the due time when overdue, else 0. */
  overdueMinutes: number;
}

export interface SweepFields {
  enabled: boolean;
  needsOwner: boolean;
  sweepEveryHours: number;
  lastCheckedAt: Date | null;
  sweepRequestedAt: Date | null;
  createdAt: Date;
}

export function sweepInfo(source: SweepFields, now: Date = new Date()): SweepInfo {
  const everyHours = source.sweepEveryHours;
  if (!source.enabled) return { state: 'paused', everyHours, nextDueAt: null, overdueMinutes: 0 };

  const requested = source.sweepRequestedAt && (!source.lastCheckedAt || source.sweepRequestedAt > source.lastCheckedAt) ? source.sweepRequestedAt : null;
  const scheduled = source.lastCheckedAt ? new Date(source.lastCheckedAt.getTime() + everyHours * 3_600_000) : source.createdAt;
  const due = requested && requested < scheduled ? requested : scheduled;
  const late = now.getTime() - due.getTime();
  const overdueMinutes = late > SWEEP_GRACE_MS ? Math.floor(late / 60_000) : 0;
  const nextDueAt = due.toISOString();

  if (source.needsOwner && !requested) return { state: 'needs_you', everyHours, nextDueAt, overdueMinutes: 0 };
  if (!source.lastCheckedAt) return { state: 'never', everyHours, nextDueAt, overdueMinutes };
  if (late < 0) return { state: 'scheduled', everyHours, nextDueAt, overdueMinutes: 0 };
  return { state: overdueMinutes > 0 ? 'overdue' : 'due', everyHours, nextDueAt, overdueMinutes };
}

/** States where an agent should sweep the site now. */
export function wantsSweep(state: SweepState): boolean {
  return state === 'never' || state === 'due' || state === 'overdue';
}
