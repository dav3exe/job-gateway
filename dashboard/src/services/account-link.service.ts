import type { KeyObject } from 'node:crypto';
import { readAccountLink, signAccountLink } from '@/lib/account-link-token';
import { ApiError } from '@/lib/api-error';
import type { Db } from '@/lib/db';

/**
 * A fresh token for a gateway still in its account. The answers matter to the gateway: only 410 LINK_REMOVED
 * (the account, or the gateway in it, is gone) stops its agent early. Anything else, a failure of ours
 * included, leaves it working until its token runs out. The signature is checked before the database is asked.
 */
export async function renewAccountLink(db: Db, key: KeyObject, token: string, now = new Date()): Promise<string> {
  const link = await readAccountLink(key, token, now);
  if (!link) throw new ApiError(401, 'UNAUTHORIZED', 'This account link is not valid.');
  const saved = await db.savedGateway.findUnique({ where: { userId_gatewayId: link }, select: { id: true } });
  if (!saved) throw new ApiError(410, 'LINK_REMOVED', 'This gateway is no longer in the account.');
  return signAccountLink(key, link, now);
}
