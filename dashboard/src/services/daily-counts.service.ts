import type { KeyObject } from 'node:crypto';
import { Prisma } from '@/generated/prisma/client';
import { readAccountLink } from '@/lib/account-link-token';
import { ApiError } from '@/lib/api-error';
import type { DbClient } from '@/lib/db';
import { savedDailyCountsSchema, type DailyCounts } from '@/schemas/daily-counts.schema';

/** Older numbers are yesterday's news. An hour more than a day, as the run's own time moves. */
const FRESH_MS = 25 * 60 * 60 * 1000;

/**
 * Keeps a gateway's numbers for its owner's next daily email, and says whether they want it and from when to count.
 * Numbers counted from another moment are left out: the gateway counts again from the one in the answer.
 */
export async function saveDailyCounts(db: DbClient, key: KeyObject, token: string, counts: DailyCounts | null, now = new Date()): Promise<{ on: boolean; since: string | null }> {
  const link = await readAccountLink(key, token, now);
  if (!link) throw new ApiError(401, 'UNAUTHORIZED', 'This account link is not valid.');
  const saved = await db.savedGateway.findUnique({ where: { userId_gatewayId: link }, select: { id: true, user: { select: { emailDaily: true, dailySentAt: true } } } });
  if (!saved) throw new ApiError(410, 'LINK_REMOVED', 'This gateway is no longer in the account.');
  const on = saved.user.emailDaily;
  const since = saved.user.dailySentAt?.toISOString() ?? null;
  if (!on) await db.savedGateway.updateMany({ where: { id: saved.id }, data: { dailyCounts: Prisma.DbNull } });
  else if (counts && counts.since === since) await db.savedGateway.updateMany({ where: { id: saved.id }, data: { dailyCounts: { ...counts, at: now.toISOString() } } });
  return { on, since };
}

/** What the owner's gateways counted since their last daily run, and whether that includes their website jobs. */
export async function gatewayCounts(db: DbClient, userId: string, lastRun: Date | null, now: Date): Promise<{ found: number; waiting: number; applied: number; withWebsiteJobs: boolean }> {
  const total = { found: 0, waiting: 0, applied: 0, withWebsiteJobs: false };
  for (const gateway of await db.savedGateway.findMany({ where: { userId }, select: { dailyCounts: true, syncKeyHash: true } })) {
    const counts = savedDailyCountsSchema.safeParse(gateway.dailyCounts).data;
    if (!counts || counts.since !== (lastRun?.toISOString() ?? null) || now.getTime() - Date.parse(counts.at) > FRESH_MS) continue;
    total.found += counts.found;
    total.waiting += counts.waiting;
    total.applied += counts.applied;
    if (gateway.syncKeyHash) total.withWebsiteJobs = true;
  }
  return total;
}
