import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { SavedGateway } from '@/generated/prisma/client';
import { ApiError } from '@/lib/api-error';
import { isUniqueViolation, type Db } from '@/lib/db';
import { sessionSecret } from '@/lib/env';

/**
 * The key a gateway syncs website jobs with (docs/plans/mobile.md, M1-4): jgs_ and 64 bytes, which are the account's
 * id, 32 random bytes and 16 of our signature over both. The signature alone proves whose key it is, so the check a
 * gateway makes every few minutes never wakes the database. Only its hash is stored. Changing SESSION_SECRET ends
 * every key.
 */
const PREFIX = 'jgs_';
const KEY = /^jgs_[\w-]{86}$/;
const ID_BYTES = 16;
const SIGNED_BYTES = 48;

const signatureOf = (signed: Buffer) => createHmac('sha256', sessionSecret()).update('sync-key:').update(signed).digest().subarray(0, 16);
const hashOf = (key: string) => createHash('sha256').update(key).digest('hex');
const unauthorized = () => new ApiError(401, 'UNAUTHORIZED', 'This sync key does not work.');

/** The account a key was made for, from the key alone. It may have been removed since: gatewayOfKey knows. */
export function accountOfKey(key: string): string {
  const bytes = KEY.test(key) ? Buffer.from(key.slice(PREFIX.length), 'base64url') : null;
  if (!bytes || !timingSafeEqual(bytes.subarray(SIGNED_BYTES), signatureOf(bytes.subarray(0, SIGNED_BYTES)))) throw unauthorized();
  return bytes.subarray(0, ID_BYTES).toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

/** The gateway a key belongs to. 410 once the owner removed it or stopped the copy: that gateway then stops syncing. */
export async function gatewayOfKey(db: Db, key: string): Promise<SavedGateway> {
  const userId = accountOfKey(key);
  const row = await db.savedGateway.findFirst({ where: { syncKeyHash: hashOf(key), userId } });
  if (!row) throw new ApiError(410, 'SYNC_REMOVED', 'The owner stopped keeping a copy of this gateway’s website jobs.');
  return row;
}

/** A key for one of the account's gateways, shown this once. Asking again replaces it and starts over with a first sync. */
export async function makeSyncKey(db: Db, userId: string, id: string): Promise<string> {
  const other = await db.savedGateway.findFirst({ where: { userId, syncKeyHash: { not: null }, id: { not: id } }, select: { name: true } });
  if (other) throw new ApiError(409, 'CONFLICT', `Another of your gateways (${other.name}) keeps the copy already. Remove that one first.`);
  const signed = Buffer.concat([Buffer.from(userId.replaceAll('-', ''), 'hex'), randomBytes(SIGNED_BYTES - ID_BYTES)]);
  const key = PREFIX + Buffer.concat([signed, signatureOf(signed)]).toString('base64url');
  try {
    const { count } = await db.savedGateway.updateMany({ where: { id, userId }, data: { syncKeyHash: hashOf(key), syncStartedAt: new Date(), syncedAt: null } });
    if (count === 0) throw new ApiError(404, 'NOT_FOUND', 'That gateway is not in your account.');
  } catch (error) {
    if (isUniqueViolation(error)) throw new ApiError(409, 'CONFLICT', 'Another of your gateways keeps the copy already. Remove that one first.');
    throw error;
  }
  return key;
}
