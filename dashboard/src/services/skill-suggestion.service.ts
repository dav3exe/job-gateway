import { ApiError } from '@/lib/api-error';
import { decodeCursor, pageOf } from '@/lib/cursor';
import { inTransaction, isUniqueViolation, type Db, type DbClient } from '@/lib/db';
import { SUGGESTIONS_WAITING, tooManyWaiting, type MySuggestion, type SuggestionInput, type SuggestionStatus } from '@/schemas/skill-suggestion.schema';
import { normalizeWebUrl } from '@/shared/url';

/**
 * Skills that people suggest (docs/plans/skills-and-admin.md, S3). Anyone signed in suggests; admins accept or decline.
 * Accepting makes no draft by itself: a draft needs the skill's files, and nothing is ever fetched from the link. The
 * admin adds those in the usual form, which then links the skill back here. Callers check who is asking.
 */

/** What one person may send in any 24 hours. */
export const SUGGESTIONS_A_DAY = 5;
const DAY_MS = 24 * 60 * 60_000;
/** The newest of a person's own. */
const MINE_SHOWN = 50;
export const SUGGESTIONS_A_PAGE = 20;

const published = { where: { status: 'published' }, select: { name: true } } as const;
const mine = { id: true, name: true, sourceUrl: true, status: true, adminNote: true, createdAt: true, skill: { select: { versions: published } } } as const;

interface MyRow {
  id: string;
  name: string;
  sourceUrl: string;
  status: string;
  adminNote: string | null;
  createdAt: Date;
  skill: { versions: { name: string }[] } | null;
}

const toMine = ({ adminNote, skill, status, createdAt, ...row }: MyRow): MySuggestion => ({
  ...row,
  status: status as SuggestionStatus,
  note: adminNote,
  skillName: skill?.versions[0]?.name ?? null,
  createdAt: createdAt.toISOString(),
});

export async function suggestSkill(db: Db, userId: string, input: SuggestionInput, now = new Date()): Promise<MySuggestion> {
  const twice = new ApiError(409, 'CONFLICT', 'You already suggested that link. It is in your suggestions.');
  try {
    return await db.$transaction(async (tx) => {
      // One at a time for each person, so two sent together cannot both be the fifth.
      await tx.$queryRaw`SELECT 1 FROM "users" WHERE "id" = ${userId}::uuid FOR UPDATE`;
      if (await tx.skillSuggestion.findUnique({ where: { userId_sourceUrl: { userId, sourceUrl: input.sourceUrl } }, select: { id: true } })) throw twice;
      const today = await tx.skillSuggestion.count({ where: { userId, createdAt: { gt: new Date(now.getTime() - DAY_MS) } } });
      if (today >= SUGGESTIONS_A_DAY) throw new ApiError(429, 'TOO_MANY', `You can suggest ${String(SUGGESTIONS_A_DAY)} skills a day. Send this one tomorrow.`);
      if ((await tx.skillSuggestion.count({ where: { userId, status: 'new' } })) >= SUGGESTIONS_WAITING) throw new ApiError(429, 'TOO_MANY_WAITING', tooManyWaiting);
      return toMine(await tx.skillSuggestion.create({ data: { userId, ...input, createdAt: now }, select: mine }));
    });
  } catch (error) {
    throw isUniqueViolation(error) ? twice : error;
  }
}

/** A person's own suggestions, newest first. */
export async function mySuggestions(db: Db, userId: string): Promise<MySuggestion[]> {
  const rows = await db.skillSuggestion.findMany({ where: { userId }, select: mine, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: MINE_SHOWN });
  return rows.map(toMine);
}

/** For admins, with who suggested it (their sign-in email): the privacy policy says admins see it. */
export interface SuggestionItem {
  id: string;
  suggestedBy: string;
  name: string;
  sourceUrl: string;
  reason: string;
  status: SuggestionStatus;
  note: string | null;
  createdAt: string;
  /** The skill's newest version, once there is one. */
  versionId: string | null;
}

/** One page of the suggestions in a state, newest first. */
export async function listSuggestions(db: Db, status: SuggestionStatus, cursor?: string, limit = SUGGESTIONS_A_PAGE): Promise<{ items: SuggestionItem[]; nextCursor: string | null }> {
  const after = cursor ? decodeCursor(cursor) : null;
  const rows = await db.skillSuggestion.findMany({
    where: { status, ...(after ? { OR: [{ createdAt: { lt: after.at } }, { createdAt: after.at, id: { lt: after.id } }] } : {}) },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    select: {
      id: true, name: true, sourceUrl: true, reason: true, adminNote: true, createdAt: true,
      user: { select: { email: true } },
      skill: { select: { versions: { orderBy: { version: 'desc' }, take: 1, select: { id: true } } } },
    },
  });
  const { page, nextCursor } = pageOf(rows, limit, (row) => row.createdAt);
  return {
    items: page.map(({ adminNote, skill, createdAt, user, ...row }) => ({ ...row, suggestedBy: user.email, status, note: adminNote, createdAt: createdAt.toISOString(), versionId: skill?.versions[0]?.id ?? null })),
    nextCursor,
  };
}

export async function countSuggestions(db: Db): Promise<Record<SuggestionStatus, number>> {
  const groups = await db.skillSuggestion.groupBy({ by: ['status'], _count: { _all: true } });
  const of = (status: SuggestionStatus) => groups.find((group) => group.status === status)?._count._all ?? 0;
  return { new: of('new'), accepted: of('accepted'), added: of('added'), declined: of('declined') };
}

/** An accepted suggestion that has no skill yet, to fill in the Add a skill form; null for any other. */
export async function suggestionToAdd(db: Db, id: string) {
  return db.skillSuggestion.findFirst({ where: { id, status: 'accepted', skillId: null }, select: { id: true, name: true, sourceUrl: true, reason: true } });
}

const decided = () => new ApiError(409, 'CONFLICT', 'This suggestion was already answered. Reload the page.');

/** Accepts a new suggestion. Returns whether its skill still has to be added: a link we already have needs nothing more. */
export async function acceptSuggestion(db: Db, id: string): Promise<{ toAdd: boolean }> {
  return inTransaction(db, async (tx) => {
    const suggestion = await tx.skillSuggestion.findUnique({ where: { id }, select: { sourceUrl: true } });
    if (!suggestion) throw decided();
    const skill = await skillFrom(tx, suggestion.sourceUrl);
    const { count } = await tx.skillSuggestion.updateMany({
      where: { id, status: 'new' },
      data: { status: skill?.published ? 'added' : 'accepted', skillId: skill?.id ?? null },
    });
    if (count === 0) throw decided();
    return { toAdd: !skill };
  });
}

/** Declines one that is new, or was accepted and then turned out not to work. The reason is for the person who sent it. */
export async function declineSuggestion(db: Db, id: string, note: string): Promise<void> {
  const { count } = await db.skillSuggestion.updateMany({ where: { id, status: { in: ['new', 'accepted'] } }, data: { status: 'declined', adminNote: note, skillId: null } });
  if (count === 0) throw decided();
}

/** The skill copied from this link, if we have one in use. */
async function skillFrom(tx: DbClient, sourceUrl: string): Promise<{ id: string; published: boolean } | null> {
  const versions = await tx.skillVersion.findMany({ where: { status: { in: ['draft', 'published'] }, sourceUrl: { not: null } }, select: { skillId: true, status: true, sourceUrl: true } });
  const same = versions.filter((version) => normalizeWebUrl(version.sourceUrl ?? '') === sourceUrl);
  const found = same.find((version) => version.status === 'published') ?? same[0];
  return found ? { id: found.skillId, published: found.status === 'published' } : null;
}

/** Ties a new draft to the suggestion it was made from, and to everyone else's accepted suggestion of the same link. */
export async function linkToSkill(tx: DbClient, id: string, skillId: string): Promise<void> {
  const suggestion = await tx.skillSuggestion.findUnique({ where: { id }, select: { sourceUrl: true } });
  if (suggestion) await tx.skillSuggestion.updateMany({ where: { sourceUrl: suggestion.sourceUrl, status: 'accepted', skillId: null }, data: { skillId } });
}

/** The skill is published, so what was suggested is there. */
export async function markAdded(tx: DbClient, skillId: string): Promise<void> {
  await tx.skillSuggestion.updateMany({ where: { skillId, status: 'accepted' }, data: { status: 'added' } });
}
