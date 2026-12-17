import { revalidateTag, unstable_cache } from 'next/cache';

/**
 * "Something is waiting for your gateway", kept in Next.js's cache and not in the database: gateways ask every few
 * minutes, which would otherwise keep the free database awake all month. The value means nothing in itself. It
 * changes when the owner does something on the copy, and the gateway syncs when it differs from the last one it saw.
 * A value lost early (an evicted entry) costs one needless sync; the twice-daily sync catches anything missed.
 * Keep the cached function as it is: its text is part of the cache key.
 */
const tagOf = (userId: string) => `sync:${userId}`;

export const readSyncFlag = (userId: string): Promise<number> => unstable_cache(() => Promise.resolve(Date.now()), ['sync-flag', userId], { tags: [tagOf(userId)] })();

/** Only after the change is stored, or the gateway would look too early. */
export function raiseSyncFlag(userId: string): void {
  revalidateTag(tagOf(userId), { expire: 0 });
}
