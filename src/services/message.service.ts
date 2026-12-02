import { decodeCursor, encodeCursor } from '../lib/cursor.js';
import { notFound } from '../lib/errors.js';
import { extractEmails, extractLinks } from '../lib/extract.js';
import type { PrismaClient } from '../lib/prisma.js';
import { findChatById } from '../models/chat.model.js';
import { deleteChatMessages, findMessagesPage, type MessageFilters } from '../models/message.model.js';

type MessageRow = Awaited<ReturnType<typeof findMessagesPage>>[number];

export interface MessageDto {
  id: string;
  chatId: string;
  /** job_source = posted in the job group; self = sent by the user from their other number. */
  chatRole: string | null;
  waMessageId: string;
  type: string;
  text: string | null;
  links: string[];
  emails: string[];
  isForwarded: boolean;
  fromMe: boolean;
  quotedWaMessageId: string | null;
  sentAt: string;
  receivedAt: string;
  origin: string;
  editedAt: string | null;
  deletedAt: string | null;
  media: unknown;
}

/** Sender JIDs are not exposed; the post text carries whatever contact details the poster chose to share. */
function toMessageDto(row: MessageRow): MessageDto {
  return {
    id: row.id,
    chatId: row.chatId,
    chatRole: row.chat.role,
    waMessageId: row.waMessageId,
    type: row.type,
    text: row.text,
    links: extractLinks(row.text),
    emails: extractEmails(row.text),
    isForwarded: row.isForwarded,
    fromMe: row.fromMe,
    quotedWaMessageId: row.quotedWaMessageId,
    sentAt: row.sentAt.toISOString(),
    receivedAt: row.receivedAt.toISOString(),
    origin: row.origin,
    editedAt: row.editedAt?.toISOString() ?? null,
    deletedAt: row.deletedAt?.toISOString() ?? null,
    media: row.media,
  };
}

export class MessageService {
  constructor(private readonly prisma: PrismaClient) {}

  async list(
    filters: MessageFilters & { cursor?: string; limit: number },
  ): Promise<{ items: MessageDto[]; nextCursor: string | null }> {
    const cursor = filters.cursor ? decodeCursor(filters.cursor) : undefined;
    const rows = await findMessagesPage(this.prisma, filters, cursor, filters.limit);
    const page = rows.slice(0, filters.limit);
    const last = page.at(-1);
    return {
      items: page.map(toMessageDto),
      nextCursor: rows.length > filters.limit && last ? encodeCursor({ at: last.sentAt, id: last.id }) : null,
    };
  }

  async listForChat(
    chatId: string,
    filters: Omit<MessageFilters, 'chatId' | 'role'> & { cursor?: string; limit: number },
  ): Promise<{ items: MessageDto[]; nextCursor: string | null }> {
    if (!(await findChatById(this.prisma, chatId))) throw notFound('Chat');
    return this.list({ ...filters, chatId });
  }

  async purgeChat(chatId: string): Promise<{ deleted: number }> {
    if (!(await findChatById(this.prisma, chatId))) throw notFound('Chat');
    return { deleted: await deleteChatMessages(this.prisma, chatId) };
  }
}
