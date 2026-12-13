import { ApiError } from '@/lib/api-error';
import type { Db } from '@/lib/db';

/** How long an attempt counts against its key. */
export const ATTEMPT_WINDOW_MS = 15 * 60_000;

/**
 * Slows down guessing: refuses once any key has `max` attempts in the last 15 minutes. Keys name the action
 * and what is limited, for example `signin:email:<address>` and `signin:ip:<address>`. Kept in the database,
 * not in memory, because a hosted dashboard runs as many short-lived functions.
 */
export async function assertAttemptsLeft(db: Db, keys: readonly string[], max: number, now = new Date()): Promise<void> {
  const since = new Date(now.getTime() - ATTEMPT_WINDOW_MS);
  // Old attempts no longer count; clearing them here keeps the table small without a scheduled job.
  await db.authAttempt.deleteMany({ where: { at: { lte: since } } });
  const counts = await Promise.all(keys.map((key) => db.authAttempt.count({ where: { key, at: { gt: since } } })));
  if (counts.some((count) => count >= max)) {
    throw new ApiError(429, 'RATE_LIMITED', 'Too many attempts. Wait 15 minutes, then try again.');
  }
}

export async function noteAttempt(db: Db, keys: readonly string[], now = new Date()): Promise<void> {
  await db.authAttempt.createMany({ data: keys.map((key) => ({ key, at: now })) });
}

/** After a good sign-in, that account's failures stop counting (the address's stay). */
export async function clearAttempts(db: Db, key: string): Promise<void> {
  await db.authAttempt.deleteMany({ where: { key } });
}
