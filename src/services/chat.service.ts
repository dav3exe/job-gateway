import { decodeCursor, encodeCursor } from '../lib/cursor.js';
import { notFound } from '../lib/errors.js';
import type { PrismaClient } from '../lib/prisma.js';
import {
  countChats,
  findChatById,
  findChatJobs,
  findChatsPage,
  findLastMessages,
  NO_MESSAGE_TIME,
  SUGGESTION_STEMS,
  updateChat,
} from '../models/chat.model.js';
import type { ListChatsQuery, UpdateChatBody } from '../schemas/api.schema.js';
import { isTelegramJid } from '../telegram/normalize.js';

type ChatWithCount = NonNullable<Awaited<ReturnType<typeof findChatById>>>;
type LastMessageRow = NonNullable<Awaited<ReturnType<typeof findLastMessages>> extends Map<string, infer Row> ? Row : never>;

/** How long a chat's "this week" counts look back. */
const WEEK_MS = 7 * 86_400_000;
/** Length of the last message preview in the chat list. */
const PREVIEW_LENGTH = 120;

export interface ChatDto {
  id: string;
  /** whatsapp | telegram */
  platform: string;
  type: string;
  name: string | null;
  monitored: boolean;
  role: string | null;
  /** How the agent should treat this chat, in the owner's words. */
  instructions: string | null;
  /** draft | send, or null to follow the platform's and then the general setting. */
  sendPolicy: string | null;
  messageCount: number;
  /** The newest stored message, for the chat list's preview line. Null when none is stored (every unwatched chat). */
  lastMessage: {
    id: string;
    type: string;
    /** Its first 120 characters: text, else text read from the image, else the voice transcript; null when it has none. */
    preview: string | null;
    sentAt: string;
    fromMe: boolean;
    isForwarded: boolean;
  } | null;
  /** When the newest stored message was sent (what sort=recent orders by). */
  lastMessageAt: string | null;
  /** Jobs and leads found in this chat (posted there or picked out of a digest there), duplicates left out. */
  jobCount: number;
  /** The same, posted in the chat in the last 7 days, split into jobs and leads (opportunities). */
  week: { jobs: number; leads: number };
  /** Whether GET /api/chats/:id/picture has a picture for it (watched chats only); else show the app's icon. */
  hasPicture: boolean;
  /** When that picture last changed, to avoid a stale cached copy. */
  pictureUpdatedAt: string | null;
  /** With suggested=true: the word in the name that made it a suggestion, lower case (for example "jobs"). */
  matchedWord?: string;
  createdAt: string;
  updatedAt: string;
}

interface ChatExtras {
  lastMessage: LastMessageRow | undefined;
  jobs: { kind: string; postedAt: Date }[];
}

function previewOf(row: LastMessageRow): string | null {
  const text = [row.text, row.ocrText, row.transcript].find((part) => part?.trim())?.trim();
  if (!text) return null;
  return text.length > PREVIEW_LENGTH ? `${text.slice(0, PREVIEW_LENGTH - 1)}…` : text;
}

/** A whole word holding one of the stems; the stems are plain letters, so they need no escaping. */
const SUGGESTION_WORD = new RegExp(String.raw`[\p{L}\p{N}]*(?:${SUGGESTION_STEMS.join('|')})[\p{L}\p{N}]*`, 'iu');

/** The whole word in the name that holds a suggestion stem, for example "jobs" in "Remote Jobs Africa". */
export function matchedWordOf(name: string | null): string | undefined {
  if (!name) return undefined;
  return SUGGESTION_WORD.exec(name)?.[0].toLowerCase();
}

/** WhatsApp identifiers (JIDs) are deliberately not part of the API response. */
function toChatDto(chat: ChatWithCount, extras: ChatExtras, now: Date): ChatDto {
  const weekStart = now.getTime() - WEEK_MS;
  const thisWeek = extras.jobs.filter((job) => job.postedAt.getTime() >= weekStart);
  const last = extras.lastMessage;
  return {
    id: chat.id,
    platform: isTelegramJid(chat.jid) ? 'telegram' : 'whatsapp',
    type: chat.type,
    name: chat.name,
    monitored: chat.monitored,
    role: chat.role,
    instructions: chat.instructions,
    sendPolicy: chat.sendPolicy,
    messageCount: chat._count.messages,
    lastMessage: last
      ? {
          id: last.id,
          type: last.type,
          preview: previewOf(last),
          sentAt: last.sentAt.toISOString(),
          fromMe: last.fromMe,
          isForwarded: last.isForwarded,
        }
      : null,
    lastMessageAt: chat.lastMessageAt?.toISOString() ?? null,
    hasPicture: chat.monitored && chat.picturePath !== null,
    pictureUpdatedAt: chat.pictureUpdatedAt?.toISOString() ?? null,
    jobCount: extras.jobs.length,
    week: {
      jobs: thisWeek.filter((job) => job.kind !== 'opportunity').length,
      leads: thisWeek.filter((job) => job.kind === 'opportunity').length,
    },
    createdAt: chat.createdAt.toISOString(),
    updatedAt: chat.updatedAt.toISOString(),
  };
}

export class ChatService {
  constructor(private readonly prisma: PrismaClient) {}

  /** Adds the last message and job counts, in a few queries for the whole page. */
  private async toDtos(chats: ChatWithCount[], options: { suggested?: boolean } = {}): Promise<ChatDto[]> {
    // Unwatched chats store no messages, so only watched ones can have a last message or jobs.
    const watched = chats.filter((chat) => chat.monitored);
    const [lastMessages, jobs] = await Promise.all([
      findLastMessages(this.prisma, watched),
      findChatJobs(this.prisma, watched.map((chat) => chat.id)),
    ]);
    const now = new Date();
    return chats.map((chat) => {
      const dto = toChatDto(chat, { lastMessage: lastMessages.get(chat.id), jobs: jobs.filter((job) => job.chatId === chat.id) }, now);
      const matchedWord = options.suggested ? matchedWordOf(chat.name) : undefined;
      return matchedWord ? { ...dto, matchedWord } : dto;
    });
  }

  async list(query: ListChatsQuery): Promise<{ items: ChatDto[]; nextCursor: string | null; total: number }> {
    const cursor = query.cursor ? decodeCursor(query.cursor) : undefined;
    const [rows, total] = await Promise.all([findChatsPage(this.prisma, query, cursor, query.limit), countChats(this.prisma, query)]);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    const at = last ? (query.sort === 'recent' ? (last.lastMessageAt ?? NO_MESSAGE_TIME) : last.createdAt) : undefined;
    return {
      items: await this.toDtos(page, { suggested: query.suggested === true }),
      nextCursor: rows.length > query.limit && last && at ? encodeCursor({ at, id: last.id }) : null,
      total,
    };
  }

  async get(id: string): Promise<ChatDto> {
    const chat = await findChatById(this.prisma, id);
    if (!chat) throw notFound('Chat');
    const [dto] = await this.toDtos([chat]);
    if (!dto) throw notFound('Chat');
    return dto;
  }

  /** Turning monitoring off stops new messages being stored; already stored ones stay until purged. */
  async update(id: string, body: UpdateChatBody): Promise<ChatDto> {
    await this.get(id);
    await updateChat(this.prisma, id, {
      ...(body.monitored !== undefined ? { monitored: body.monitored } : {}),
      ...(body.role !== undefined ? { role: body.role } : {}),
      ...(body.instructions !== undefined ? { instructions: body.instructions } : {}),
      ...(body.sendPolicy !== undefined ? { sendPolicy: body.sendPolicy } : {}),
    });
    return this.get(id);
  }
}
