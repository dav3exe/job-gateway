import type { Chat } from '../generated/prisma/client.js';
import { chatPlatformWhere, type ChatPlatform } from '../lib/platform.js';
import type { PrismaClient } from '../lib/prisma.js';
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
  type?: ChatType;
  /** "none" selects chats without a role. */
  role?: ChatRole | 'none';
  monitored?: boolean;
  platform?: ChatPlatform[];
  q?: string;
}

/** Newest first, by creation time then id. Returns one extra row so the caller can tell if more exist. */
export function findChatsPage(
  prisma: PrismaClient,
  filters: ChatFilters,
  cursor: { at: Date; id: string } | undefined,
  limit: number,
) {
  return prisma.chat.findMany({
    where: {
      ...(filters.type ? { type: filters.type } : {}),
      ...(filters.role ? { role: filters.role === 'none' ? null : filters.role } : {}),
      ...(filters.monitored !== undefined ? { monitored: filters.monitored } : {}),
      ...chatPlatformWhere(filters.platform),
      ...(filters.q ? { name: { contains: filters.q } } : {}),
      ...(cursor
        ? { OR: [{ createdAt: { lt: cursor.at } }, { createdAt: cursor.at, id: { lt: cursor.id } }] }
        : {}),
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    include: { _count: { select: { messages: true } } },
  });
}

export function findChatById(prisma: PrismaClient, id: string) {
  return prisma.chat.findUnique({ where: { id }, include: { _count: { select: { messages: true } } } });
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
    await tx.message.deleteMany({
      where: { chatId: dropId, waMessageId: { in: kept.map((message) => message.waMessageId) } },
    });
    await tx.message.updateMany({ where: { chatId: dropId }, data: { chatId: keepId } });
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
