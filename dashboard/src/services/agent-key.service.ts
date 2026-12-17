import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { AgentKey } from '@/generated/prisma/client';
import { ApiError } from '@/lib/api-error';
import type { Db } from '@/lib/db';
import { sessionSecret } from '@/lib/env';

/**
 * The account's one agent key, and how often the agent may work with it (docs/plans/website-sweeps-and-storage.md):
 * a run lasts an hour from its first call, and an account has one run a day, or two while an
 * enabled website is set to every 12 hours. The free database sleeps between runs.
 */

/**
 * jgw_ and 48 bytes: 32 random, then 16 of our signature over them. The signature lets an invented key be refused
 * without asking the database, which strangers could otherwise keep awake. Changing SESSION_SECRET ends every key.
 */
const PREFIX = 'jgw_';
const KEY = /^jgw_[\w-]{64}$/;
const RANDOM_BYTES = 32;
const signatureOf = (random: Buffer) => createHmac('sha256', sessionSecret()).update('agent-key:').update(random).digest().subarray(0, 16);

function isOurKey(key: string): boolean {
  if (!KEY.test(key)) return false;
  const bytes = Buffer.from(key.slice(PREFIX.length), 'base64url');
  return timingSafeEqual(bytes.subarray(RANDOM_BYTES), signatureOf(bytes.subarray(0, RANDOM_BYTES)));
}

const HOUR_MS = 3_600_000;
export const RUN_MS = HOUR_MS;
/** An hour short of a day, so a daily schedule that starts a few minutes early is not refused. */
export const RUNS_WINDOW_MS = 23 * HOUR_MS;

const hashOf = (key: string) => createHash('sha256').update(key).digest('hex');

/** The token of an `Authorization: Bearer` header; "" for any other kind. */
export const bearerToken = (header: string): string => /^Bearer +(\S+) *$/i.exec(header)?.[1] ?? '';

interface Runs {
  runStartedAt: Date | null;
  previousRunStartedAt: Date | null;
}

export const isOpen = (runs: Runs, now: Date): boolean => runs.runStartedAt !== null && now.getTime() < runs.runStartedAt.getTime() + RUN_MS;

/** Its last run was not long ago, so it may still have something from it to record. */
export const ranLately = (runs: Runs, now = new Date()): boolean => runs.runStartedAt !== null && now.getTime() - runs.runStartedAt.getTime() < 24 * HOUR_MS;

export type RunsPerDay = 1 | 2;

/** Two while any enabled website is set to more often than daily, otherwise one. */
async function runsPerDayOf(db: Db, userId: string): Promise<RunsPerDay> {
  const frequent = await db.websiteSource.findFirst({ where: { userId, enabled: true, sweepEveryHours: { lt: 24 } }, select: { id: true } });
  return frequent ? 2 : 1;
}

/** When the next run may start, or null if one is open or may start now. */
export function nextRunAt(runs: Runs, runsPerDay: RunsPerDay, now: Date): Date | null {
  const counted = runsPerDay === 1 ? runs.runStartedAt : runs.previousRunStartedAt;
  if (isOpen(runs, now) || !counted) return null;
  const next = new Date(counted.getTime() + RUNS_WINDOW_MS);
  return next > now ? next : null;
}

export interface AgentKeyDto {
  madeAt: string;
  lastRunAt: string | null;
  runsPerDay: RunsPerDay;
  nextRunAt: string | null;
}

/** The key's dates, never the key: null when the account has none. */
export async function getAgentKey(db: Db, userId: string, now = new Date()): Promise<AgentKeyDto | null> {
  const row = await db.agentKey.findUnique({ where: { userId } });
  if (!row?.keyHash) return null;
  const runsPerDay = await runsPerDayOf(db, userId);
  return {
    madeAt: row.madeAt.toISOString(),
    lastRunAt: row.runStartedAt?.toISOString() ?? null,
    runsPerDay,
    nextRunAt: nextRunAt(row, runsPerDay, now)?.toISOString() ?? null,
  };
}

/** A new key, shown this once. It replaces the old one, which stops working at once. */
export async function makeAgentKey(db: Db, userId: string): Promise<string> {
  const random = randomBytes(RANDOM_BYTES);
  const key = PREFIX + Buffer.concat([random, signatureOf(random)]).toString('base64url');
  const data = { keyHash: hashOf(key), madeAt: new Date() };
  await db.agentKey.upsert({ where: { userId }, create: { userId, ...data }, update: data });
  return key;
}

export async function removeAgentKey(db: Db, userId: string): Promise<void> {
  await db.agentKey.updateMany({ where: { userId }, data: { keyHash: null } });
}

const CALLS_PER_MINUTE = 120;
/** Calls this minute per key hash. Each server instance counts its own, so this only stops a runaway agent. */
const calls = { minute: 0, counts: new Map<string, number>() };

function limitCalls(hash: string, now: Date): void {
  const minute = Math.floor(now.getTime() / 60_000);
  if (calls.minute !== minute) {
    calls.minute = minute;
    calls.counts.clear();
  }
  const count = (calls.counts.get(hash) ?? 0) + 1;
  calls.counts.set(hash, count);
  if (count > CALLS_PER_MINUTE) throw new ApiError(429, 'TOO_MANY_REQUESTS', 'Too many calls in a minute. Wait a minute, then carry on.');
}

export type AgentKeyRow = AgentKey;

/** The account a key belongs to; 401 for anything else. A key we did not sign never reaches the database. */
export async function agentOfKey(db: Db, key: string, now = new Date()): Promise<AgentKeyRow> {
  let row: AgentKeyRow | null = null;
  if (isOurKey(key)) {
    const keyHash = hashOf(key);
    limitCalls(keyHash, now);
    row = await db.agentKey.findUnique({ where: { keyHash } });
  }
  if (!row) throw new ApiError(401, 'UNAUTHORIZED', 'This agent key does not work. Ask the owner to make a new one on the Agent page of the dashboard.');
  return row;
}

/** Carries on the open run or starts the next one; 429 when the day's runs are used. */
export async function startRun(db: Db, row: AgentKeyRow, now = new Date()): Promise<void> {
  if (isOpen(row, now)) return;
  const runsPerDay = await runsPerDayOf(db, row.userId);
  const next = nextRunAt(row, runsPerDay, now);
  if (next) {
    throw new ApiError(
      429,
      'RUN_LIMIT',
      `${runsPerDay === 1 ? "Today's run is" : "Both of today's runs are"} used. The next one can start from ${next.toISOString()}: stop here and tell the owner. You can still record what you already did (update_job, save_draft, mark_draft_sent, attach_application).`,
    );
  }
  // Only if no other call started it since this one read the row; if one did, the run is open all the same.
  await db.agentKey.updateMany({
    where: { userId: row.userId, runStartedAt: row.runStartedAt },
    data: { runStartedAt: now, previousRunStartedAt: row.runStartedAt },
  });
}
