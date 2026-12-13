import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '../lib/prisma.js';

/** Prefix so the id reads as a gateway's wherever it shows up (the dashboard's account, a log). */
const ID_PREFIX = 'gw_';

const known = new WeakMap<PrismaClient, Promise<string>>();

/**
 * This gateway's own id: made the first time it is asked for and kept in the database, so it stays the same
 * across restarts and changes only when all data is deleted. Calls made at the same time share one lookup.
 */
export function gatewayId(prisma: PrismaClient): Promise<string> {
  let id = known.get(prisma);
  if (!id) {
    id = prisma.gatewayIdentity
      .upsert({ where: { id: 'self' }, create: { gatewayId: ID_PREFIX + randomUUID() }, update: {}, select: { gatewayId: true } })
      .then((row) => row.gatewayId);
    // A failed lookup is not remembered, so the next call tries again.
    id.catch(() => known.delete(prisma));
    known.set(prisma, id);
  }
  return id;
}

/** The id if it was made already, without making one: for GET routes, which never write. */
export async function existingGatewayId(prisma: PrismaClient): Promise<string | null> {
  const row = await prisma.gatewayIdentity.findUnique({ where: { id: 'self' }, select: { gatewayId: true } });
  return row?.gatewayId ?? null;
}
