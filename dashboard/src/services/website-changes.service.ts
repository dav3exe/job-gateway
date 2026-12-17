import type { Prisma, SavedGateway } from '@/generated/prisma/client';
import { ApiError } from '@/lib/api-error';
import type { Db, DbClient } from '@/lib/db';
import type { CopyChanges } from '@/schemas/account.schema';
import { syncActionSchema, type SyncAction } from '@/shared/sync.schema';

/**
 * Once a gateway keeps its website jobs here, our data is only a copy (M1-4). What the owner does on it is done here
 * at once and noted, in one transaction, for the gateway to do too; the gateway's answer then settles it.
 */

/** A first sync the gateway has not gone on with for this long was given up: the data here is then still the only one. */
export const FIRST_SYNC_MS = 10 * 60_000;

/** copy: a gateway holds the data. joining: its first sync is running. own: our data is the only one. */
export type CopyState = { state: 'own'; gateway: null } | { state: 'copy' | 'joining'; gateway: SavedGateway };

export async function copyState(db: DbClient, userId: string, now = new Date()): Promise<CopyState> {
  const gateway = await db.savedGateway.findFirst({ where: { userId, syncKeyHash: { not: null } } });
  if (gateway?.syncedAt) return { state: 'copy', gateway };
  if (gateway?.syncStartedAt && now.getTime() - gateway.syncStartedAt.getTime() < FIRST_SYNC_MS) return { state: 'joining', gateway };
  return { state: 'own', gateway: null };
}

const joining = () => new ApiError(409, 'FIRST_SYNC', 'Your gateway is copying your website jobs. Try again in a minute.');

/**
 * Runs one thing the owner did, and notes it for the gateway when ours is a copy. `recorded` says whether to tell
 * the gateway that something waits. An `act` that fails leaves no note.
 */
export async function ownerChange<T>(db: Db, userId: string, actionOf: (db: DbClient) => Promise<SyncAction>, act: (db: DbClient) => Promise<T>): Promise<{ result: T; recorded: boolean }> {
  const { state } = await copyState(db, userId);
  if (state === 'joining') throw joining();
  if (state === 'own') return { result: await act(db), recorded: false };
  return db.$transaction(async (tx) => {
    // The gateway's batch takes the same lock, so a change is never noted halfway through one.
    await lockCopy(tx, userId);
    const action = await actionOf(tx);
    const result = await act(tx);
    await tx.websiteChange.create({ data: { userId, action: action as Prisma.InputJsonValue } });
    return { result, recorded: true };
  });
}

/** One writer at a time for an account's copy, until the transaction ends. */
export async function lockCopy(tx: DbClient, userId: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM "users" WHERE "id" = ${userId}::uuid FOR UPDATE`;
}

/** For what only an agent does (reporting jobs, saving drafts): once a gateway holds the data, that happens there. */
export async function refuseOnCopy(db: Db, userId: string): Promise<void> {
  if ((await copyState(db, userId)).state !== 'own') {
    throw new ApiError(409, 'USE_GATEWAY', 'This account’s website jobs are on its gateway now. Work there: the owner copies the agent instructions from the Job Gateway app.');
  }
}

/** How many changes wait for the gateway, and those it refused. */
export async function listChanges(db: Db, userId: string): Promise<CopyChanges> {
  const rows = await db.websiteChange.findMany({ where: { userId }, orderBy: [{ at: 'desc' }, { id: 'desc' }], take: 200 });
  const refused = rows.flatMap((row) => {
    const action = syncActionSchema.safeParse(row.action);
    return row.refused !== null && action.success ? [{ id: row.id, at: row.at.toISOString(), kind: action.data.kind, url: 'url' in action.data ? action.data.url : null, message: row.refused }] : [];
  });
  const waiting = rows.filter((row) => row.refused === null);
  return { waiting: waiting.length, newestAt: waiting[0]?.at.toISOString() ?? null, refused };
}

/** The owner has read why a change was refused. One still waiting cannot be taken back. */
export async function dismissChange(db: Db, userId: string, id: string): Promise<void> {
  const { count } = await db.websiteChange.deleteMany({ where: { id, userId, refused: { not: null } } });
  if (count === 0) throw new ApiError(404, 'NOT_FOUND', 'Change not found.');
}
