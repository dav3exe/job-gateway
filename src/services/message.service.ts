import { resolve, sep } from 'node:path';
import { decodeCursor, encodeCursor } from '../lib/cursor.js';
import { notFound } from '../lib/errors.js';
import { extractEmails, extractLinks } from '../lib/extract.js';
import type { PrismaClient } from '../lib/prisma.js';
import { findChatById, later, refreshMessageTimes } from '../models/chat.model.js';
import { deleteChatMessages, findMessagesPage, messageInclude, type MessageFilters } from '../models/message.model.js';
import { mediaInfoSchema } from '../schemas/normalized-event.schema.js';
import { combinedText } from '../lib/job-text.js';
import { isTelegramJid } from '../telegram/normalize.js';

type MessageRow = Awaited<ReturnType<typeof findMessagesPage>>[number];

export interface MessageDto {
  id: string;
  chatId: string;
  /** job_source = posted in the job group; self = sent by the user from their other number. */
  chatRole: string | null;
  /** The chat's name as WhatsApp shows it (the group subject), when known. */
  chatName: string | null;
  /** whatsapp | telegram */
  platform: string;
  waMessageId: string;
  type: string;
  text: string | null;
  /** Text read from the image by local OCR, when the message is an image. */
  ocrText: string | null;
  /** Voice note text from local Parakeet, when the message is an English voice note. */
  transcript: string | null;
  /** The language a voice note was spoken in when it was not transcribed because it is not English (fr, yo, ...). */
  transcriptLanguage: string | null;
  /** none | pending | downloaded | failed | skipped */
  mediaStatus: string;
  /** Path to fetch the file from this API (same API key), once downloaded. */
  mediaUrl: string | null;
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
  /** { mimetype, fileSize, fileName }, and for voice notes and audio `seconds` (null when not recorded). */
  media: unknown;
  /** The job or lead this message became, for "Became a job: …". title is the job's role, when known. */
  job: { id: string; title: string | null; status: string } | null;
}

/** The role the job session or the gateway recorded, used as the job's title. */
function jobTitle(extracted: unknown): string | null {
  if (extracted === null || typeof extracted !== 'object' || Array.isArray(extracted)) return null;
  const role: unknown = (extracted as Record<string, unknown>).role;
  return typeof role === 'string' && role.trim() ? role.trim() : null;
}

/** Audio gets an explicit seconds (null for notes stored before lengths were recorded). */
function mediaOf(row: MessageRow): unknown {
  if (row.type !== 'audio' || row.media === null) return row.media;
  const info = mediaInfoSchema.safeParse(row.media);
  return info.success ? { ...info.data, seconds: info.data.seconds ?? null } : row.media;
}

/** Sender JIDs are not exposed; the post text carries whatever contact details the poster chose to share. */
function toMessageDto(row: MessageRow): MessageDto {
  return {
    id: row.id,
    chatId: row.chatId,
    chatRole: row.chat.role,
    chatName: row.chat.name,
    platform: isTelegramJid(row.chat.jid) ? 'telegram' : 'whatsapp',
    waMessageId: row.waMessageId,
    type: row.type,
    text: row.text,
    ocrText: row.ocrText,
    transcript: row.transcript,
    transcriptLanguage: row.transcriptLanguage,
    mediaStatus: row.mediaStatus,
    mediaUrl: row.mediaStatus === 'downloaded' ? `/api/messages/${row.id}/media` : null,
    links: extractLinks(combinedText(row.text, row.ocrText, row.transcript)),
    emails: extractEmails(combinedText(row.text, row.ocrText, row.transcript)),
    isForwarded: row.isForwarded,
    fromMe: row.fromMe,
    quotedWaMessageId: row.quotedWaMessageId,
    sentAt: row.sentAt.toISOString(),
    receivedAt: row.receivedAt.toISOString(),
    origin: row.origin,
    editedAt: row.editedAt?.toISOString() ?? null,
    deletedAt: row.deletedAt?.toISOString() ?? null,
    media: mediaOf(row),
    job: row.job ? { id: row.job.id, title: jobTitle(row.job.extracted), status: row.job.status } : null,
  };
}

export class MessageService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly mediaDir: string,
  ) {}

  /** Absolute path and type of a downloaded file, only for messages in monitored chats. */
  async mediaFile(id: string): Promise<{ path: string; mimetype: string; fileName: string | null }> {
    const message = await this.prisma.message.findFirst({
      where: { id, mediaStatus: 'downloaded', chat: { monitored: true } },
      select: { mediaPath: true, media: true },
    });
    if (!message?.mediaPath) throw notFound('Media');
    const root = resolve(this.mediaDir);
    const path = resolve(root, message.mediaPath);
    // mediaPath is always "<id>.<ext>" written by the gateway; this guards against anything else.
    if (!path.startsWith(root + sep)) throw notFound('Media');
    const info = mediaInfoSchema.safeParse(message.media);
    return { path, mimetype: (info.success ? info.data.mimetype : undefined) ?? 'application/octet-stream', fileName: (info.success ? info.data.fileName : undefined) ?? null };
  }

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

  /** Messages by id in the given order (used to return search hits). Monitored chats only. */
  async byIds(ids: string[]): Promise<MessageDto[]> {
    const rows = await this.prisma.message.findMany({
      where: { id: { in: ids }, chat: { monitored: true } },
      include: messageInclude,
    });
    const byId = new Map(rows.map((row) => [row.id, row]));
    return ids.flatMap((id) => {
      const row = byId.get(id);
      return row ? [toMessageDto(row)] : [];
    });
  }

  async purgeChat(chatId: string): Promise<{ deleted: number }> {
    const chat = await findChatById(this.prisma, chatId);
    if (!chat) throw notFound('Chat');
    // Kept before the delete, so a catch-up never brings the cleared messages back. Clearing again, with only older
    // kept posts left, must not move it back.
    await this.prisma.chat.update({ where: { id: chatId }, data: { clearedThrough: later(chat.clearedThrough, chat.lastMessageAt) } });
    const deleted = await deleteChatMessages(this.prisma, chatId);
    await refreshMessageTimes(this.prisma, [chatId]);
    return { deleted };
  }
}
