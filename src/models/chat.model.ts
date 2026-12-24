import { type Chat, Prisma } from '../generated/prisma/client.js';
import { chatPlatformWhere, type ChatPlatform } from '../lib/platform.js';
import type { PrismaClient } from '../lib/prisma.js';
import type { JobStatus } from '../schemas/api.schema.js';
import type { ChatType } from '../schemas/normalized-event.schema.js';

export type ChatRole = 'job_source' | 'self';

/** All chats matching any of the given JIDs, by primary or alternative identity. */
export function findChatsByJids(prisma: PrismaClient, jids: string[]): Promise<Chat[]> {
  return prisma.chat.findMany({
    where: { OR: [{ jid: { in: jids } }, { altJid: { in: jids } }] },
    orderBy: { createdAt: 'asc' },
  });
}

export function createChat(
  prisma: PrismaClient,
  data: { jid: string; altJid?: string; type: ChatType; name?: string; monitored?: boolean; role?: ChatRole },
): Promise<Chat> {
  return prisma.chat.create({ data });
}

export interface ChatFilters {
  type?: ChatType[];
  /** "none" selects chats without a role. */
  role?: ChatRole | 'none';
  monitored?: boolean;
  platform?: ChatPlatform[];
  q?: string;
  /** Unwatched chats whose name suggests jobs (see SUGGESTION_STEMS). */
  suggested?: boolean;
  /** created: newest chat first (default). recent: newest message first, chats with none last. */
  sort?: 'created' | 'recent';
}

/**
 * Parts of a chat name that suggest it posts jobs: job(s), hiring, talent, career(s), vacancy or vacancies,
 * recruit(ing, ment, ers). Matched anywhere in the name, case-insensitive for ASCII.
 */
export const SUGGESTION_STEMS = ['job', 'hiring', 'talent', 'career', 'vacanc', 'recruit'] as const;

/**
 * In the recent order, chats with no message time sort last. Their cursor carries this time instead of
 * null, so the cursor format stays the same; no stored message is ever this old.
 */
export const NO_MESSAGE_TIME = new Date(0);

function chatWhere(filters: ChatFilters): Prisma.ChatWhereInput {
  return {
    ...(filters.type && filters.type.length > 0 ? { type: { in: filters.type } } : {}),
    ...(filters.role ? { role: filters.role === 'none' ? null : filters.role } : {}),
    ...(filters.suggested ? { monitored: false } : filters.monitored !== undefined ? { monitored: filters.monitored } : {}),
    ...chatPlatformWhere(filters.platform),
    AND: [
      ...(filters.q ? [{ name: { contains: filters.q } }] : []),
      ...(filters.suggested ? [{ OR: SUGGESTION_STEMS.map((stem) => ({ name: { contains: stem } })) }] : []),
    ],
  };
}

function cursorWhere(sort: ChatFilters['sort'], cursor: { at: Date; id: string }): Prisma.ChatWhereInput {
  if (sort !== 'recent') return { OR: [{ createdAt: { lt: cursor.at } }, { createdAt: cursor.at, id: { lt: cursor.id } }] };
  if (cursor.at.getTime() === NO_MESSAGE_TIME.getTime()) return { lastMessageAt: null, id: { lt: cursor.id } };
  return {
    OR: [{ lastMessageAt: { lt: cursor.at } }, { lastMessageAt: cursor.at, id: { lt: cursor.id } }, { lastMessageAt: null }],
  };
}

/** One page in the chosen order, id as tie-breaker. Returns one extra row so the caller can tell if more exist. */
export function findChatsPage(
  prisma: PrismaClient,
  filters: ChatFilters,
  cursor: { at: Date; id: string } | undefined,
  limit: number,
) {
  return prisma.chat.findMany({
    where: { AND: [chatWhere(filters), ...(cursor ? [cursorWhere(filters.sort, cursor)] : [])] },
    orderBy:
      filters.sort === 'recent'
        ? [{ lastMessageAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }]
        : [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    include: { _count: { select: { messages: true } } },
  });
}

/** How many chats match the filters, across every page. */
export function countChats(prisma: PrismaClient, filters: ChatFilters): Promise<number> {
  return prisma.chat.count({ where: chatWhere(filters) });
}

/** The newest stored message of each of these chats, for the chat list's preview line. */
export async function findLastMessages(prisma: PrismaClient, chats: { id: string; lastMessageAt: Date | null }[]) {
  const rows = await Promise.all(
    chats
      .filter((chat) => chat.lastMessageAt !== null)
      .map((chat) =>
        prisma.message.findFirst({
          where: { chatId: chat.id },
          orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
          select: { id: true, chatId: true, type: true, text: true, ocrText: true, transcript: true, sentAt: true, fromMe: true, isForwarded: true },
        }),
      ),
  );
  return new Map(rows.flatMap((row) => (row ? [[row.chatId, row] as const] : [])));
}

/**
 * How many jobs and leads were found in each of these chats (posted there, or picked out of a digest there),
 * duplicates left out: all time, and posted in the chat since `since`, split by kind. Counted by post time, not
 * when the gateway found it: a chat caught up from its history did not post all of it this week.
 */
export async function countChatJobs(prisma: PrismaClient, chatIds: string[], since: Date) {
  if (chatIds.length === 0) return new Map<string, { total: number; week: { jobs: number; leads: number } }>();
  // One grouped query for the whole page. A job's post is its own message, or for a lead picked out of a
  // digest (no message of its own) the digest message: the same rule as message ?? originMessage.
  const rows = await prisma.$queryRaw<{ chatId: string; total: bigint | number; jobs: bigint | number | null; leads: bigint | number | null }[]>`
    SELECT m.chatId AS chatId,
      COUNT(*) AS total,
      SUM(CASE WHEN m.sentAt >= ${since} AND j.kind <> 'opportunity' THEN 1 ELSE 0 END) AS jobs,
      SUM(CASE WHEN m.sentAt >= ${since} AND j.kind = 'opportunity' THEN 1 ELSE 0 END) AS leads
    FROM JobPost j
    JOIN Message m ON m.id = COALESCE(j.messageId, j.originMessageId)
    WHERE j.status <> 'duplicate' AND m.chatId IN (${Prisma.join(chatIds)})
    GROUP BY m.chatId`;
  return new Map(
    rows.map((row) => [row.chatId, { total: Number(row.total), week: { jobs: Number(row.jobs ?? 0), leads: Number(row.leads ?? 0) } }] as const),
  );
}

/** A message was stored: move the chat's newest message time forward, never back. */
export async function noteMessageTime(prisma: PrismaClient, chatId: string, sentAt: Date): Promise<void> {
  await prisma.chat.updateMany({
    where: { id: chatId, OR: [{ lastMessageAt: null }, { lastMessageAt: { lt: sentAt } }] },
    data: { lastMessageAt: sentAt },
  });
}

/** Messages were deleted: set each chat's newest message time again from what is left. */
export async function refreshMessageTimes(prisma: PrismaClient, chatIds: string[]): Promise<void> {
  for (const chatId of new Set(chatIds)) {
    const newest = await prisma.message.findFirst({ where: { chatId }, orderBy: { sentAt: 'desc' }, select: { sentAt: true } });
    await prisma.chat.updateMany({ where: { id: chatId }, data: { lastMessageAt: newest?.sentAt ?? null } });
  }
}

/** The later of two times, either of which may be missing. */
export function later(a: Date | null, b: Date | null): Date | null {
  return a && b ? new Date(Math.max(a.getTime(), b.getTime())) : (a ?? b);
}

export function findChatById(prisma: PrismaClient, id: string) {
  return prisma.chat.findUnique({ where: { id }, include: { _count: { select: { messages: true } } } });
}

const jobChoiceSelect = { id: true, status: true, statusChangedAt: true } satisfies Prisma.JobPostSelect;
type JobChoice = { status: string; statusChangedAt: Date | null };

/** How far a job got. Losing the record of an application is worse than losing a choice to look closer. */
const PROGRESS: Partial<Record<string, number>> = { shortlisted: 1, applied: 2, contacted: 2, replied: 3 } satisfies Partial<Record<JobStatus, number>>;

/** Whether job `a` is the one to keep over `b`, for one message: the one that got further, then the later status change. */
function gotFurther(a: JobChoice, b: JobChoice): boolean {
  const further = (PROGRESS[a.status] ?? 0) - (PROGRESS[b.status] ?? 0);
  if (further !== 0) return further > 0;
  return (a.statusChangedAt?.getTime() ?? 0) > (b.statusChangedAt?.getTime() ?? 0);
}

/**
 * Folds `dropId` into `keepId` in one transaction: messages move across (a message both rows
 * already hold is kept once, on the kept row), settings are combined, and the dropped row's
 * identity becomes the kept row's alternative identity.
 */
export async function mergeChats(prisma: PrismaClient, keepId: string, dropId: string): Promise<Chat> {
  return prisma.$transaction(async (tx) => {
    const keep = await tx.chat.findUniqueOrThrow({ where: { id: keepId } });
    const drop = await tx.chat.findUniqueOrThrow({ where: { id: dropId } });
    const kept = await tx.message.findMany({ where: { chatId: keepId }, select: { waMessageId: true } });
    const shared = { chatId: dropId, waMessageId: { in: kept.map((message) => message.waMessageId) } };
    // A dropped copy with a job, or with leads picked out of it, hands them to the kept copy before it goes.
    const copies = await tx.message.findMany({
      where: { ...shared, OR: [{ job: { isNot: null } }, { leads: { some: {} } }] },
      select: { id: true, waMessageId: true, job: { select: jobChoiceSelect } },
    });
    const keptCopies = new Map(
      (
        await tx.message.findMany({
          where: { chatId: keepId, waMessageId: { in: copies.map((copy) => copy.waMessageId) } },
          select: { id: true, waMessageId: true, job: { select: jobChoiceSelect } },
        })
      ).map((copy) => [copy.waMessageId, copy]),
    );
    for (const copy of copies) {
      const keptCopy = keptCopies.get(copy.waMessageId);
      if (!keptCopy) continue;
      await tx.jobPost.updateMany({ where: { originMessageId: copy.id }, data: { originMessageId: keptCopy.id } });
      if (!copy.job || (keptCopy.job && !gotFurther(copy.job, keptCopy.job))) continue;
      // messageId is unique: the kept copy's own job (the one that got less far) goes first. Its history stays, unlinked.
      if (keptCopy.job) await tx.jobPost.delete({ where: { id: keptCopy.job.id } });
      await tx.jobPost.update({ where: { id: copy.job.id }, data: { messageId: keptCopy.id } });
    }
    await tx.message.deleteMany({ where: shared });
    await tx.message.updateMany({ where: { chatId: dropId }, data: { chatId: keepId } });
    // Job history keeps the chat's id without a link to it, so nothing else would move it.
    await tx.jobEvent.updateMany({ where: { chatId: dropId }, data: { chatId: keepId } });
    await tx.chat.delete({ where: { id: dropId } });
    const otherIdentity = [drop.jid, drop.altJid].find((jid) => jid && jid !== keep.jid);
    return tx.chat.update({
      where: { id: keepId },
      data: {
        monitored: keep.monitored || drop.monitored,
        role: keep.role ?? drop.role,
        name: keep.name ?? drop.name,
        instructions: keep.instructions ?? drop.instructions,
        sendPolicy: keep.sendPolicy ?? drop.sendPolicy,
        // The messages moved across, so the newer of the two newest message times is the kept chat's.
        lastMessageAt: later(keep.lastMessageAt, drop.lastMessageAt),
        clearedThrough: later(keep.clearedThrough, drop.clearedThrough),
        ...(!keep.altJid && otherIdentity ? { altJid: otherIdentity } : {}),
      },
    });
  });
}

export function updateChat(
  prisma: PrismaClient,
  id: string,
  data: { altJid?: string; name?: string; monitored?: boolean; role?: ChatRole | null; instructions?: string | null; sendPolicy?: string | null },
): Promise<Chat> {
  return prisma.chat.update({ where: { id }, data });
}
