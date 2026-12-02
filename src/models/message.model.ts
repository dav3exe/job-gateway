import { Prisma } from '../generated/prisma/client.js';
import type { PrismaClient } from '../lib/prisma.js';
import type { MediaInfo, MessageOrigin, MessageType } from '../schemas/normalized-event.schema.js';

export interface NewMessage {
  chatId: string;
  waMessageId: string;
  senderJid?: string;
  senderAltJid?: string;
  fromMe: boolean;
  type: MessageType;
  text?: string;
  isForwarded: boolean;
  quotedWaMessageId?: string;
  sentAt: Date;
  origin: MessageOrigin;
  media?: MediaInfo;
}

/**
 * Inserts a message once. The (chatId, waMessageId) unique index is the idempotency guard:
 * a repeat of the same event returns false instead of creating a second row.
 */
export async function insertMessageOnce(prisma: PrismaClient, message: NewMessage): Promise<boolean> {
  try {
    await prisma.message.create({ data: message });
    return true;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return false;
    throw error;
  }
}

export function findOldestMessage(prisma: PrismaClient, chatId: string) {
  return prisma.message.findFirst({
    where: { chatId },
    orderBy: [{ sentAt: 'asc' }, { id: 'asc' }],
    select: { waMessageId: true, fromMe: true, sentAt: true },
  });
}

export function countMessages(prisma: PrismaClient, chatId: string): Promise<number> {
  return prisma.message.count({ where: { chatId } });
}

export interface MessageFilters {
  q?: string;
  chatId?: string;
  role?: 'job_source' | 'self';
  type?: MessageType;
  forwarded?: boolean;
  after?: Date;
  before?: Date;
}

/** Newest first by WhatsApp time, id as tie-breaker. Returns one extra row to detect a next page. */
export function findMessagesPage(
  prisma: PrismaClient,
  filters: MessageFilters,
  cursor: { at: Date; id: string } | undefined,
  limit: number,
) {
  const sentAt = {
    ...(filters.after ? { gte: filters.after } : {}),
    ...(filters.before ? { lt: filters.before } : {}),
  };
  return prisma.message.findMany({
    where: {
      // Only monitored chats are ever readable, even if rows remain from before monitoring was turned off.
      chat: { monitored: true, ...(filters.role ? { role: filters.role } : {}) },
      ...(filters.chatId ? { chatId: filters.chatId } : {}),
      ...(filters.type ? { type: filters.type } : {}),
      ...(filters.forwarded !== undefined ? { isForwarded: filters.forwarded } : {}),
      // SQLite LIKE: case-insensitive for ASCII letters.
      ...(filters.q ? { text: { contains: filters.q } } : {}),
      ...(Object.keys(sentAt).length > 0 ? { sentAt } : {}),
      ...(cursor ? { OR: [{ sentAt: { lt: cursor.at } }, { sentAt: cursor.at, id: { lt: cursor.id } }] } : {}),
    },
    orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    include: { chat: { select: { role: true } } },
  });
}

export async function deleteChatMessages(prisma: PrismaClient, chatId: string): Promise<number> {
  const result = await prisma.message.deleteMany({ where: { chatId } });
  return result.count;
}

export function findLatestReceived(prisma: PrismaClient) {
  return prisma.message.findFirst({ orderBy: { receivedAt: 'desc' }, select: { receivedAt: true } });
}

/** Returns how many rows changed (0 when the original message was never stored). */
export async function applyEdit(
  prisma: PrismaClient,
  chatId: string,
  waMessageId: string,
  text: string,
  editedAt: Date,
): Promise<number> {
  const result = await prisma.message.updateMany({
    where: { chatId, waMessageId, deletedAt: null },
    data: { text, editedAt },
  });
  return result.count;
}

/** "Deleted for everyone": the row stays so the deletion is visible, the text goes. */
export async function applyRevoke(
  prisma: PrismaClient,
  chatId: string,
  waMessageId: string,
  deletedAt: Date,
): Promise<number> {
  const result = await prisma.message.updateMany({
    where: { chatId, waMessageId },
    data: { text: null, deletedAt },
  });
  return result.count;
}
