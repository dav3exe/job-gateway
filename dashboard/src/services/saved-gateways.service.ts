import { accountDeleted, ApiError } from '@/lib/api-error';
import { isAway } from './website-changes.service';
import { isMissingOwner, type Db } from '@/lib/db';
import { lockCopy } from './website-changes.service';
import type { RecordGatewayInput, SavedGatewayDto } from '@/schemas/account.schema';
import { deleteBlobs } from '@/lib/blob-store';
import { screenshotPaths } from './screenshots.service';

const notFound = () => new ApiError(404, 'NOT_FOUND', 'That gateway is not in your account.');

/** More than anyone runs; the list is never unbounded. */
export const MAX_GATEWAYS = 50;

const columns = { id: true, gatewayId: true, name: true, pairedAt: true, lastSeenAt: true, syncKeyHash: true, syncedAt: true } as const;

type Row = { id: string; gatewayId: string; name: string; pairedAt: Date; lastSeenAt: Date; syncKeyHash: string | null; syncedAt: Date | null };

const toDto = (row: Row): SavedGatewayDto => ({
  id: row.id,
  gatewayId: row.gatewayId,
  name: row.name,
  pairedAt: row.pairedAt.toISOString(),
  lastSeenAt: row.lastSeenAt.toISOString(),
  copy: row.syncKeyHash === null ? null : { syncedAt: row.syncedAt?.toISOString() ?? null, away: isAway(row) },
});

/** Every query here is scoped by the user id from the verified session. */
export async function listGateways(db: Db, userId: string): Promise<SavedGatewayDto[]> {
  const rows = await db.savedGateway.findMany({
    where: { userId },
    select: columns,
    orderBy: [{ lastSeenAt: 'desc' }, { id: 'desc' }],
    take: MAX_GATEWAYS,
  });
  return rows.map(toDto);
}

/** Adds the gateway, or marks it seen now (one upsert, safe to repeat). */
export async function recordGateway(db: Db, userId: string, { gatewayId, name }: Pick<RecordGatewayInput, 'gatewayId' | 'name'>, now = new Date()): Promise<SavedGatewayDto> {
  const existing = await db.savedGateway.findUnique({ where: { userId_gatewayId: { userId, gatewayId } }, select: { id: true } });
  if (!existing && (await db.savedGateway.count({ where: { userId } })) >= MAX_GATEWAYS) {
    throw new ApiError(409, 'TOO_MANY_GATEWAYS', `An account keeps at most ${String(MAX_GATEWAYS)} gateways. Remove one first.`);
  }
  try {
    const row = await db.savedGateway.upsert({
      where: { userId_gatewayId: { userId, gatewayId } },
      create: { userId, gatewayId, name, pairedAt: now, lastSeenAt: now },
      update: { name, lastSeenAt: now },
      select: columns,
    });
    return toDto(row);
  } catch (error) {
    // Its only owner is the account.
    if (isMissingOwner(error)) throw accountDeleted();
    throw error;
  }
}

/** Another user's record answers the same as a missing one. */
export async function removeGateway(db: Db, userId: string, id: string): Promise<void> {
  await db.$transaction(async (tx) => {
    await lockCopy(tx, userId);
    const row = await tx.savedGateway.findFirst({ where: { id, userId }, select: { syncKeyHash: true } });
    if (!row) throw notFound();
    await tx.savedGateway.deleteMany({ where: { id, userId } });
    if (row.syncKeyHash === null) return;
    // The copy carries on as the only data, under the limits of an account without a gateway.
    await tx.websiteChange.deleteMany({ where: { userId } });
    await tx.websiteSource.updateMany({ where: { userId, sweepEveryHours: { lt: 12 } }, data: { sweepEveryHours: 12 } });
    await tx.websiteSource.updateMany({ where: { userId, sweepEveryHours: { gt: 24 } }, data: { sweepEveryHours: 24 } });
  });
}

/** The owner stops keeping a copy: it is deleted here, the gateway keeps everything and is told at its next sync. */
export async function stopCopy(db: Db, userId: string, id: string): Promise<void> {
  const forget: string[] = [];
  await db.$transaction(async (tx) => {
    await lockCopy(tx, userId);
    const row = await tx.savedGateway.findFirst({ where: { id, userId, syncKeyHash: { not: null } }, select: { syncedAt: true } });
    if (!row) throw new ApiError(404, 'NOT_FOUND', 'That gateway keeps no copy here.');
    await tx.savedGateway.updateMany({ where: { id, userId }, data: { syncKeyHash: null, syncStartedAt: null, syncedAt: null } });
    // Before the first sync is done, what is here may be the only copy there is.
    if (row.syncedAt === null) return;
    await tx.websiteChange.deleteMany({ where: { userId } });
    forget.push(...(await screenshotPaths(tx, { job: { userId } })));
    await tx.websiteJob.deleteMany({ where: { userId } });
    await tx.websiteSource.deleteMany({ where: { userId } });
    await tx.websiteInstruction.deleteMany({ where: { userId } });
  });
  await deleteBlobs(forget);
}
