import type { Chat } from '../generated/prisma/client.js';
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

export function updateChat(
  prisma: PrismaClient,
  id: string,
  data: { altJid?: string; name?: string; monitored?: boolean; role?: ChatRole | null },
): Promise<Chat> {
  return prisma.chat.update({ where: { id }, data });
}
