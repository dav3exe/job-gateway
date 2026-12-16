import { ApiError } from '@/lib/api-error';
import type { Db } from '@/lib/db';
import type { RecordGatewayInput, SavedGatewayDto } from '@/schemas/account.schema';

/** More than anyone runs; the list is never unbounded. */
export const MAX_GATEWAYS = 50;

const columns = { id: true, gatewayId: true, name: true, pairedAt: true, lastSeenAt: true } as const;

type Row = { id: string; gatewayId: string; name: string; pairedAt: Date; lastSeenAt: Date };

const toDto = (row: Row): SavedGatewayDto => ({
  id: row.id,
  gatewayId: row.gatewayId,
  name: row.name,
  pairedAt: row.pairedAt.toISOString(),
  lastSeenAt: row.lastSeenAt.toISOString(),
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
  const row = await db.savedGateway.upsert({
    where: { userId_gatewayId: { userId, gatewayId } },
    create: { userId, gatewayId, name, pairedAt: now, lastSeenAt: now },
    update: { name, lastSeenAt: now },
    select: columns,
  });
  return toDto(row);
}

/** Another user's record answers the same as a missing one. */
export async function removeGateway(db: Db, userId: string, id: string): Promise<void> {
  const { count } = await db.savedGateway.deleteMany({ where: { id, userId } });
  if (count === 0) throw new ApiError(404, 'NOT_FOUND', 'That gateway is not in your account.');
}
