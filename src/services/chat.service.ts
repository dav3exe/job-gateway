import { decodeCursor, encodeCursor } from '../lib/cursor.js';
import { notFound } from '../lib/errors.js';
import type { PrismaClient } from '../lib/prisma.js';
import { findChatById, findChatsPage, updateChat } from '../models/chat.model.js';
import type { ListChatsQuery, UpdateChatBody } from '../schemas/api.schema.js';
import { isTelegramJid } from '../telegram/normalize.js';

type ChatWithCount = NonNullable<Awaited<ReturnType<typeof findChatById>>>;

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
  createdAt: string;
  updatedAt: string;
}

/** WhatsApp identifiers (JIDs) are deliberately not part of the API response. */
function toChatDto(chat: ChatWithCount): ChatDto {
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
    createdAt: chat.createdAt.toISOString(),
    updatedAt: chat.updatedAt.toISOString(),
  };
}

export class ChatService {
  constructor(private readonly prisma: PrismaClient) {}

  async list(query: ListChatsQuery): Promise<{ items: ChatDto[]; nextCursor: string | null }> {
    const cursor = query.cursor ? decodeCursor(query.cursor) : undefined;
    const rows = await findChatsPage(this.prisma, query, cursor, query.limit);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: page.map(toChatDto),
      nextCursor: rows.length > query.limit && last ? encodeCursor({ at: last.createdAt, id: last.id }) : null,
    };
  }

  async get(id: string): Promise<ChatDto> {
    const chat = await findChatById(this.prisma, id);
    if (!chat) throw notFound('Chat');
    return toChatDto(chat);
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
