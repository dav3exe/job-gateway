import type { Prisma, SavedGateway } from '@/generated/prisma/client';
import { ApiError } from '@/lib/api-error';
import type { Db, DbClient } from '@/lib/db';
import type { CopyChanges } from '@/schemas/account.schema';
import { syncActionSchema, type SyncAction } from '@/shared/sync.schema';
import type { Caller } from './website-sources.service';

/**
 * Once a gateway keeps its website jobs here, our data is only a copy (M1-4). What the owner does on it, or their agent
 * while the gateway is away, is done here at once and noted, in one transaction, for the gateway to do too; the gateway's answer then settles it.
 */

/** A first sync the gateway has not gone on with for this long was given up: the data here is then still the only one. */
export const FIRST_SYNC_MS = 10 * 60_000;

/** A gateway not heard from for this long is away: the owner's agent may then work here, until it is back. */
export const AWAY_MS = 24 * 3_600_000;
export const isAway = (gateway: Pick<SavedGateway, 'syncedAt'>, now = new Date()): boolean => gateway.syncedAt !== null && now.getTime() - gateway.syncedAt.getTime() >= AWAY_MS;

/** copy: a gateway holds the data. joining: its first sync is running. own: our data is the only one. */
export type CopyState = { state: 'own'; gateway: null } | { state: 'copy'; gateway: SavedGateway; away: boolean } | { state: 'joining'; gateway: SavedGateway };

export async function copyState(db: DbClient, userId: string, now = new Date()): Promise<CopyState> {
  const gateway = await db.savedGateway.findFirst({ where: { userId, syncKeyHash: { not: null } } });
  if (gateway?.syncedAt) return { state: 'copy', gateway, away: isAway(gateway, now) };
  if (gateway?.syncStartedAt && now.getTime() - gateway.syncStartedAt.getTime() < FIRST_SYNC_MS) return { state: 'joining', gateway };
  return { state: 'own', gateway: null };
}

const joining = () => new ApiError(409, 'FIRST_SYNC', 'Your gateway is copying your website jobs. Try again in a minute.');

/**
 * Runs one thing done on the copy, and notes it for the gateway when ours is one. `recorded` says whether to tell
 * the gateway that something waits. An `act` that fails leaves no note, nor does one whose action is null (it changed
 * nothing).
 */
export async function noteChange<T>(db: Db, userId: string, by: Caller, actionOf: (db: DbClient) => Promise<SyncAction | null>, act: (db: DbClient) => Promise<T>): Promise<{ result: T; recorded: boolean }> {
  const { state } = await copyState(db, userId);
  if (state === 'joining') throw joining();
  if (state === 'own') return { result: await act(db), recorded: false };
  return db.$transaction(async (tx) => {
    // The gateway's batch takes the same lock, so a change is never noted halfway through one.
    await lockCopy(tx, userId);
    const action = await actionOf(tx);
    const result = await act(tx);
    if (action) await tx.websiteChange.create({ data: { userId, by, action: action as Prisma.InputJsonValue } });
    return { result, recorded: action !== null };
  });
}

/** One writer at a time for an account's copy, until the transaction ends. */
export async function lockCopy(tx: DbClient, userId: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM "users" WHERE "id" = ${userId}::uuid FOR UPDATE`;
}

/** Two agents must never work the same list: while a gateway holds the jobs, the one there does. */
export const goToGateway = () =>
  new ApiError(409, 'USE_GATEWAY', 'This account’s website jobs are on its gateway now. Work there: the owner copies the agent instructions from the Job Gateway app.');

/** For what only an agent does (reporting jobs, saving drafts): an owner has no use for it on a copy. */
export async function refuseOnCopy(db: Db, userId: string): Promise<void> {
  if ((await copyState(db, userId)).state !== 'own') throw goToGateway();
}

/** How many of the owner's changes wait for the gateway, and what it refused of theirs and their agent's. */
export async function listChanges(db: Db, userId: string): Promise<CopyChanges> {
  const [waiting, rows] = await Promise.all([
    db.websiteChange.aggregate({ where: { userId, by: 'owner', refused: null }, _count: { _all: true }, _max: { at: true } }),
    db.websiteChange.findMany({ where: { userId, refused: { not: null } }, orderBy: [{ at: 'desc' }, { id: 'desc' }], take: 50 }),
  ]);
  const refused = rows.flatMap((row) => {
    const action = syncActionSchema.safeParse(row.action);
    return row.refused !== null && action.success
      ? [{ id: row.id, at: row.at.toISOString(), by: row.by as Caller, kind: action.data.kind, url: 'url' in action.data ? action.data.url : null, message: row.refused }]
      : [];
  });
  return { waiting: waiting._count._all, newestAt: waiting._max.at?.toISOString() ?? null, refused };
}

/** The owner has read why a change was refused. One still waiting cannot be taken back. */
export async function dismissChange(db: Db, userId: string, id: string): Promise<void> {
  const { count } = await db.websiteChange.deleteMany({ where: { id, userId, refused: { not: null } } });
  if (count === 0) throw new ApiError(404, 'NOT_FOUND', 'Change not found.');
}
