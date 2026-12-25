import { chatPlatformWhere, type ChatPlatform } from '../lib/platform.js';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaClient } from '../lib/prisma.js';
import type { JobStatus } from '../schemas/api.schema.js';
import type { MediaInfo, MessageOrigin, MessageType } from '../schemas/normalized-event.schema.js';

/**
 * Jobs in these states are a record of what was done (kept, applied to, or reached out to), so their posts
 * outlive the retention window and a chat purge.
 */
export const KEEP_JOB_STATUSES: readonly JobStatus[] = ['shortlisted', 'applied', 'contacted', 'replied'];

/** Posts of jobs in KEEP_JOB_STATUSES. Deleting a message deletes its job (onDelete: Cascade), so these stay. */
export const actedOnMessagesWhere: Prisma.MessageWhereInput = { job: { status: { in: [...KEEP_JOB_STATUSES] } } };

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
  /** Sealed (encrypted) media reference. */
  mediaHandle?: string;
  mediaStatus?: 'none' | 'pending' | 'skipped';
}

export type InsertOutcome = 'created' | 'duplicate' | 'duplicate-media-attached';

/**
 * Inserts a message once. The (chatId, waMessageId) unique index is the idempotency guard:
 * a repeat of the same event does not create a second row. If the stored row has no media
 * reference yet and the repeat carries one (a resent history message), it is attached.
 */
export async function insertMessageOnce(
  prisma: PrismaClient,
  message: NewMessage,
): Promise<{ outcome: InsertOutcome; id?: string }> {
  try {
    const created = await prisma.message.create({ data: message, select: { id: true } });
    return { outcome: 'created', id: created.id };
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
    if (!message.mediaHandle) return { outcome: 'duplicate' };
    const attached = await prisma.message.updateMany({
      where: { chatId: message.chatId, waMessageId: message.waMessageId, mediaHandle: null },
      data: { mediaHandle: message.mediaHandle, mediaStatus: message.mediaStatus ?? 'none' },
    });
    return { outcome: attached.count > 0 ? 'duplicate-media-attached' : 'duplicate' };
  }
}

export function findOldestMessage(prisma: PrismaClient, chatId: string) {
  return prisma.message.findFirst({
    where: { chatId },
    orderBy: [{ sentAt: 'asc' }, { id: 'asc' }],
    select: { waMessageId: true, fromMe: true, sentAt: true },
  });
}

/** Whether a chat holds this message, by the id its app gave it. */
export async function hasMessage(prisma: PrismaClient, chatId: string, waMessageId: string): Promise<boolean> {
  return (await prisma.message.count({ where: { chatId, waMessageId } })) > 0;
}

export function countMessages(prisma: PrismaClient, chatId: string): Promise<number> {
  return prisma.message.count({ where: { chatId } });
}

/** What a message is shown with: its chat, and the job or lead it became. */
export const messageInclude = {
  chat: { select: { role: true, name: true, jid: true } },
  job: { select: { id: true, status: true, extracted: true } },
} satisfies Prisma.MessageInclude;

export interface MessageFilters {
  q?: string;
  chatId?: string;
  role?: 'job_source' | 'self';
  platform?: ChatPlatform[];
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
      chat: { monitored: true, ...(filters.role ? { role: filters.role } : {}), ...chatPlatformWhere(filters.platform) },
      ...(filters.chatId ? { chatId: filters.chatId } : {}),
      ...(filters.type ? { type: filters.type } : {}),
      ...(filters.forwarded !== undefined ? { isForwarded: filters.forwarded } : {}),
      ...(Object.keys(sentAt).length > 0 ? { sentAt } : {}),
      AND: [
        // SQLite LIKE: case-insensitive for ASCII letters. Text read from images is searched too.
        ...(filters.q
          ? [{ OR: [{ text: { contains: filters.q } }, { ocrText: { contains: filters.q } }, { transcript: { contains: filters.q } }] }]
          : []),
        ...(cursor ? [{ OR: [{ sentAt: { lt: cursor.at } }, { sentAt: cursor.at, id: { lt: cursor.id } }] }] : []),
      ],
    },
    orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    include: messageInclude,
  });
}

/** Deletes a chat's messages, except the posts of jobs the owner or an agent acted on. */
export async function deleteChatMessages(prisma: PrismaClient, chatId: string): Promise<number> {
  const result = await prisma.message.deleteMany({ where: { chatId, NOT: actedOnMessagesWhere } });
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
    // Re-check edited posts for a job, in case the edit turned chatter into a listing.
    data: { text, editedAt, processingStatus: 'none', embeddedAt: null },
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
