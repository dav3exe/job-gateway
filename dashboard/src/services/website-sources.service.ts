import type { Prisma } from '@/generated/prisma/client';
import { ApiError } from '@/lib/api-error';
import { decodeCursor, pageOf } from '@/lib/cursor';
import { isUniqueViolation, type DbClient } from '@/lib/db';
import type { CreateWebsiteSource } from '@/schemas/website-store.schema';
import { sweepInfo, type SweepFields, type SweepInfo, type SweepState } from '@/shared/sweep';
import type { ListSourcesQuery, UpdateSourceBody } from '@/shared/website.schema';

/** Who is asking: the signed-in owner, or their agent with its key (M1-2). */
export type Caller = 'owner' | 'agent';

/** Keeps one account from filling the free database. */
export const MAX_SOURCES = 100;

const include = { _count: { select: { jobs: true } } } satisfies Prisma.WebsiteSourceInclude;
type Row = Prisma.WebsiteSourceGetPayload<{ include: typeof include }>;

const notFound = () => new ApiError(404, 'NOT_FOUND', 'Source not found.');

/**
 * A site counts as due up to two hours early. A daily run may start an hour early and may have searched the site at the
 * end of its hour the day before; to the minute, that site would be missed until the day after.
 */
const DUE_EARLY_MS = 2 * 3_600_000;
export function hostedSweep(row: SweepFields, now = new Date()): SweepInfo {
  const info = sweepInfo(row, now);
  const soon = info.state === 'scheduled' && info.nextDueAt !== null && Date.parse(info.nextDueAt) - now.getTime() <= DUE_EARLY_MS;
  return soon ? { ...info, state: 'due' } : info;
}

/** The gateway's SourceDto. Logos are not kept here. */
function toDto(row: Row) {
  return {
    id: row.id,
    kind: 'website',
    name: row.name,
    url: row.url,
    searchFor: row.searchFor,
    instructions: row.instructions,
    sendPolicy: row.sendPolicy,
    enabled: row.enabled,
    createdBy: row.createdBy,
    lastCheckedAt: row.lastCheckedAt?.toISOString() ?? null,
    lastCheckNote: row.lastCheckNote,
    sweep: hostedSweep(row),
    jobCount: row._count.jobs,
    hasLogo: false,
    logoUpdatedAt: null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
export type WebsiteSourceDto = ReturnType<typeof toDto>;

/** Newest first. Every query here is scoped by the account. */
export async function listSources(db: DbClient, userId: string, query: ListSourcesQuery): Promise<{ items: WebsiteSourceDto[]; nextCursor: string | null }> {
  const cursor = query.cursor ? decodeCursor(query.cursor) : null;
  const rows = await db.websiteSource.findMany({
    where: {
      userId,
      enabled: query.enabled,
      ...(cursor ? { OR: [{ createdAt: { lt: cursor.at } }, { createdAt: cursor.at, id: { lt: cursor.id } }] } : {}),
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: query.limit + 1,
    include,
  });
  const { page, nextCursor } = pageOf(rows, query.limit, (row) => row.createdAt);
  return { items: page.map(toDto), nextCursor };
}

/** Counts per sweep state. */
export async function sweepSummary(db: DbClient, userId: string) {
  const rows = await db.websiteSource.findMany({ where: { userId }, take: MAX_SOURCES });
  const counts: Record<SweepState, number> = { paused: 0, needs_you: 0, never: 0, due: 0, overdue: 0, scheduled: 0 };
  for (const row of rows) counts[hostedSweep(row).state] += 1;
  return { total: rows.length, watched: rows.length - counts.paused, attention: counts.overdue + counts.never + counts.needs_you, ...counts };
}

export async function getSource(db: DbClient, userId: string, id: string): Promise<WebsiteSourceDto> {
  const row = await db.websiteSource.findFirst({ where: { id, userId }, include });
  if (!row) throw notFound();
  return toDto(row);
}

export async function createSource(db: DbClient, userId: string, body: CreateWebsiteSource, caller: Caller): Promise<WebsiteSourceDto> {
  if ((await db.websiteSource.count({ where: { userId } })) >= MAX_SOURCES) {
    throw new ApiError(409, 'TOO_MANY_SOURCES', `An account keeps at most ${String(MAX_SOURCES)} websites. Remove one first.`);
  }
  try {
    const data = { userId, url: body.url, name: body.name ?? new URL(body.url).hostname, searchFor: body.searchFor || null, createdBy: caller };
    return toDto(await db.websiteSource.create({ data, include }));
  } catch (error) {
    if (isUniqueViolation(error)) throw new ApiError(409, 'CONFLICT', 'That site is already a source.');
    throw error;
  }
}

/** One scoped statement: another account's site answers the same as a missing one. */
async function change(db: DbClient, userId: string, id: string, data: Prisma.WebsiteSourceUpdateManyMutationInput): Promise<WebsiteSourceDto> {
  const { count } = await db.websiteSource.updateMany({ where: { id, userId }, data });
  if (count === 0) throw notFound();
  return getSource(db, userId, id);
}

/** An agent may rename a site or change what to look for; how it is treated is the owner's choice, as on a gateway. */
export async function updateSource(db: DbClient, userId: string, id: string, body: UpdateSourceBody, caller: Caller): Promise<WebsiteSourceDto> {
  const ownerOnly = [body.instructions, body.sendPolicy, body.sweepEveryHours].some((value) => value !== undefined);
  if (caller !== 'owner' && ownerOnly) {
    throw new ApiError(403, 'FORBIDDEN', 'Only the owner can change instructions, the send setting or the sweep interval.');
  }
  return change(db, userId, id, {
    name: body.name,
    searchFor: body.searchFor === undefined ? undefined : body.searchFor || null,
    enabled: body.enabled,
    instructions: body.instructions,
    sendPolicy: body.sendPolicy,
    sweepEveryHours: body.sweepEveryHours,
  });
}

/** An agent searched this site: when, and what it found or why it could not. */
export function recordCheck(db: DbClient, userId: string, id: string, note: string, needsOwner = false): Promise<WebsiteSourceDto> {
  return change(db, userId, id, { lastCheckedAt: new Date(), lastCheckNote: note, needsOwner, sweepRequestedAt: null });
}

/** The owner pressed Sweep now: due at once, for the agent's next run. */
export function requestSweep(db: DbClient, userId: string, id: string): Promise<WebsiteSourceDto> {
  return change(db, userId, id, { sweepRequestedAt: new Date(), enabled: true });
}

/** Its jobs stay (the database clears their sourceId). */
export async function removeSource(db: DbClient, userId: string, id: string): Promise<void> {
  const { count } = await db.websiteSource.deleteMany({ where: { id, userId } });
  if (count === 0) throw notFound();
}
