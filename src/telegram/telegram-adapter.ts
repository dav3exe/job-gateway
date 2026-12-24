import { MemoryStorage, TelegramClient, type Message, type Peer } from '@mtcute/node';
import type { Logger } from 'pino';
import { decrypt, encrypt } from '../lib/crypto.js';
import type { PrismaClient } from '../lib/prisma.js';
import type { MediaRef } from '../schemas/normalized-event.schema.js';
import type { GatewaySink } from '../whatsapp/whatsapp-adapter.js';
import { normalizeTelegramMessage, SAVED_MESSAGES_NAME, telegramChatJid, telegramChatRef, TELEGRAM_PREFIX, type TelegramMessageLike } from './normalize.js';

/** Row in AuthState holding the encrypted Telegram session string. */
export const TELEGRAM_SESSION_ID = 'telegram:session';
/** How long a chat picture may take, lookup and download together. */
const PICTURE_TIMEOUT_MS = 10_000;
/** Messages asked for at a time per watched chat when catching up after the gateway was off. */
const CATCH_UP_LIMIT = 100;
/** Most pages fetched per chat in one catch-up, so a huge backlog cannot keep it going for ever. */
const CATCH_UP_MAX_PAGES = 20;

interface HistoryOffset {
  id: number;
  date: number;
}
type HistoryPage<T> = T[] & { next?: HistoryOffset | undefined };

/**
 * Every message one page function gives, oldest first. Telegram's getHistory answers newest first, and each page's
 * next offset goes further back, so this keeps asking until a page comes back empty or with no next (nothing older
 * is left above minId). A short page is not the end: deleted messages can make a full page come back short.
 * complete is false when it stopped at maxPages: the oldest were left out, as the newest matter more.
 */
export async function historySince<T>(
  getPage: (offset: HistoryOffset | undefined) => Promise<HistoryPage<T>>,
  maxPages = CATCH_UP_MAX_PAGES,
): Promise<{ messages: T[]; complete: boolean }> {
  const pages: T[][] = [];
  let offset: HistoryOffset | undefined;
  for (let page = 0; page < maxPages; page += 1) {
    const messages = await getPage(offset);
    pages.push(messages);
    if (messages.length === 0 || !messages.next) return { messages: pages.flat().reverse(), complete: true };
    offset = messages.next;
  }
  return { messages: pages.flat().reverse(), complete: false };
}

export interface TelegramCredentials {
  apiId: number;
  apiHash: string;
}

/**
 * A client that keeps nothing on disk: the session lives only in memory and in the encrypted
 * AuthState row, never in a plain session file.
 */
export function telegramClient(credentials: TelegramCredentials): TelegramClient {
  return new TelegramClient({ apiId: credentials.apiId, apiHash: credentials.apiHash, storage: new MemoryStorage() });
}

export async function loadTelegramSession(prisma: PrismaClient, key: Buffer): Promise<string | null> {
  const row = await prisma.authState.findUnique({ where: { id: TELEGRAM_SESSION_ID } });
  return row ? decrypt(row.value, key) : null;
}

export async function saveTelegramSession(prisma: PrismaClient, key: Buffer, session: string): Promise<void> {
  const value = encrypt(session, key);
  await prisma.authState.upsert({ where: { id: TELEGRAM_SESSION_ID }, create: { id: TELEGRAM_SESSION_ID, value }, update: { value } });
}

function chatKindOf(peer: Peer): TelegramMessageLike['chatKind'] {
  if (peer.type !== 'chat') return 'private';
  return peer.chatType === 'channel' ? 'channel' : 'group';
}

/** The plain fields the gateway uses, read off an mtcute message. `meId` marks your Saved Messages. */
export function toMessageLike(message: Message, meId: number): TelegramMessageLike {
  const peer = message.chat;
  const media = message.media;
  let mapped: TelegramMessageLike['media'];
  if (media?.type === 'photo') {
    mapped = { kind: 'photo' };
  } else if (media?.type === 'document' || media?.type === 'voice' || media?.type === 'audio' || media?.type === 'video') {
    mapped = {
      kind: 'document',
      mimeType: media.mimeType,
      size: media.fileSize,
      fileName: media.type === 'document' ? (media.fileName ?? undefined) : undefined,
      seconds: media.type === 'voice' || media.type === 'audio' ? media.duration : undefined,
    };
  } else if (media) {
    mapped = { kind: 'other' };
  }
  return {
    chatId: String(peer.id),
    chatKind: chatKindOf(peer),
    chatTitle: peer.type === 'chat' ? peer.title : undefined,
    isSaved: peer.type === 'user' && peer.id === meId,
    id: message.id,
    date: Math.floor(message.date.getTime() / 1000),
    text: message.text,
    out: message.isOutgoing,
    forwarded: message.forward !== null,
    replyToId: message.replyToMessage?.id ?? undefined,
    media: mapped,
  };
}

/**
 * Reads Telegram groups and channels through Tolu's own account (a user client, which Telegram
 * allows with an API id from my.telegram.org). Read-only: it never sends anything. Messages go
 * through the same sink as WhatsApp, so storage, OCR, jobs and the API are shared.
 */
export class TelegramAdapter {
  private client: TelegramClient | null = null;
  /** Your own Telegram user id; its private chat is Saved Messages. */
  private meId = 0;
  /** Live messages are stored strictly one after another. */
  private queue: Promise<void> = Promise.resolve();
  /** The owner paused reading Telegram on the dashboard; the login stays saved. */
  private paused = false;

  constructor(
    private readonly options: {
      prisma: PrismaClient;
      encryptionKey: Buffer;
      credentials: TelegramCredentials;
      sink: GatewaySink;
      logger: Logger;
    },
  ) {}

  status(): 'off' | 'open' | 'paused' {
    if (this.paused) return 'paused';
    return this.client ? 'open' : 'off';
  }

  /** Connects with the saved session. Returns false (and stays off) when nobody has logged in yet. */
  async start(): Promise<boolean> {
    const { prisma, encryptionKey, credentials, sink, logger } = this.options;
    const session = await loadTelegramSession(prisma, encryptionKey);
    if (!session) {
      logger.warn('Telegram is enabled but not logged in. Run: npm.cmd run telegram:login');
      return false;
    }
    const client = telegramClient(credentials);
    await client.importSession(session);
    try {
      this.meId = (await client.getMe()).id;
    } catch (error) {
      logger.error({ err: error }, 'The saved Telegram session no longer works. Run: npm.cmd run telegram:login');
      await client.destroy();
      return false;
    }
    this.client = client;

    // Groups and channels you are in become chats you can choose to watch. Private chats are skipped.
    const refs = [];
    for await (const dialog of client.iterDialogs({ limit: 500 })) {
      const kind = chatKindOf(dialog.peer);
      if (kind !== 'private' && dialog.peer.type === 'chat') {
        refs.push(telegramChatRef({ chatId: String(dialog.peer.id), chatKind: kind, chatTitle: dialog.peer.title }));
      }
    }
    // Saved Messages is always watched, as your own forwards and notes (like the WhatsApp second number).
    const savedJid = telegramChatJid(String(this.meId));
    refs.push(telegramChatRef({ chatId: String(this.meId), chatKind: 'individual', chatTitle: SAVED_MESSAGES_NAME }));
    await sink.onChats(refs);
    await prisma.chat.updateMany({ where: { jid: savedJid, OR: [{ role: null }, { monitored: false }] }, data: { role: 'self', monitored: true } });
    logger.info({ chats: refs.length }, 'Telegram chats synced');

    client.onNewMessage.add((message) => {
      const normalized = normalizeTelegramMessage(toMessageLike(message, this.meId));
      if (!normalized) return;
      // The sink expects one call at a time (like WhatsApp delivers): two messages from a chat seen for
      // the first time would otherwise both try to create it.
      this.queue = this.queue
        .then(() => sink.onEvents([normalized], 'live'))
        .catch((error: unknown) => {
          logger.error({ err: error }, 'Telegram message could not be stored');
        });
    });
    await client.startUpdatesLoop();
    await this.catchUp();
    logger.info('Telegram connected');
    return true;
  }

  /** Fetches messages that arrived in watched Telegram chats while the gateway was off. */
  private async catchUp(): Promise<void> {
    const { prisma, sink, logger } = this.options;
    const client = this.client;
    if (!client) return;
    const chats = await prisma.chat.findMany({ where: { monitored: true, jid: { startsWith: TELEGRAM_PREFIX } }, select: { id: true, jid: true } });
    for (const chat of chats) {
      // Telegram gives a chat's messages rising ids in the order they were sent, so the newest stored by time has the
      // highest id. Two sent in the same second can only make minId lower, and the one fetched again is a duplicate.
      const newest = await prisma.message.findFirst({ where: { chatId: chat.id }, orderBy: { sentAt: 'desc' }, select: { waMessageId: true } });
      const minId = newest ? Number(newest.waMessageId) : 0;
      const peerId = Number(chat.jid.slice(TELEGRAM_PREFIX.length));
      try {
        // A chat with nothing stored yet gets only its latest page, as before, not months of old posts.
        const { messages, complete } = await historySince(
          (offset) => client.getHistory(peerId, { limit: CATCH_UP_LIMIT, minId, ...(offset ? { offset } : {}) }),
          newest ? CATCH_UP_MAX_PAGES : 1,
        );
        if (!complete && newest) logger.warn({ chatId: chat.id, fetched: messages.length }, 'Telegram catch-up stopped at its limit; older missed messages in this chat were left out');
        const events = messages.flatMap((message) => normalizeTelegramMessage(toMessageLike(message, this.meId)) ?? []);
        if (events.length > 0) await sink.onEvents(events, 'offline');
      } catch (error) {
        logger.warn({ err: error, chatId: chat.id }, 'Telegram catch-up failed for a chat');
      }
    }
  }

  async stop(): Promise<void> {
    await this.client?.destroy();
    this.client = null;
  }

  /** Disconnects and stays off until resume(); the saved login is kept. */
  async pause(): Promise<void> {
    this.paused = true;
    await this.stop();
  }

  /**
   * Connects again; start() then fetches what arrived in watched chats while paused (catchUp). Returns false,
   * and stays paused, when the saved login no longer works.
   */
  async resume(): Promise<boolean> {
    if (!this.paused) return this.client !== null;
    this.paused = false;
    let started = false;
    try {
      started = await this.start();
    } finally {
      // A failed start (no login, or the network) leaves it paused, so the switch and the status agree.
      if (!started) {
        this.paused = true;
        await this.stop();
      }
    }
    return started;
  }

  /** Downloads a Telegram photo or file named by a ref from normalizeTelegramMessage. */
  async downloadMedia(ref: MediaRef, maxBytes: number): Promise<Buffer> {
    if (!this.client) throw new Error('Telegram is not connected.');
    const match = /^tg:(-?\d+)\/(\d+)$/.exec(ref.url ?? '');
    if (!match?.[1] || !match[2]) throw new Error('Not a Telegram media reference.');
    const [message] = await this.client.getMessages(Number(match[1]), Number(match[2]));
    const media = message?.media;
    if (!media || !(media.type === 'photo' || media.type === 'document' || media.type === 'voice' || media.type === 'audio')) {
      throw new Error('Telegram message or its file is no longer available.');
    }
    if (media.fileSize !== undefined && media.fileSize > maxBytes) throw new Error('File is larger than the media limit.');
    const file = Buffer.from(await this.client.downloadAsBuffer(media));
    if (file.length > maxBytes) throw new Error('File is larger than the media limit.');
    return file;
  }

  /**
   * The chat's small (160 px) photo, or null when it has none. Rejects when Telegram is off or cannot be
   * reached, so the caller tries again later.
   */
  async fetchChatPicture(jid: string, timeoutMs = PICTURE_TIMEOUT_MS): Promise<Buffer | null> {
    const client = this.client;
    if (!client) throw new Error('Telegram is not connected.');
    // Telegram can ask a client to wait (FLOOD_WAIT) for many minutes; a picture is not worth that. The
    // deadline rejects, so the saved picture is kept and asked for again later.
    const signal = AbortSignal.timeout(timeoutMs);
    const timedOut = new Promise<never>((_resolve, reject) => {
      signal.addEventListener('abort', () => {
        reject(new Error('Telegram did not give the picture in time.'));
      });
    });
    const peer = await Promise.race([client.getPeer(Number(jid.slice(TELEGRAM_PREFIX.length))), timedOut]);
    if (!peer.photo) return null;
    return Buffer.from(await Promise.race([client.downloadAsBuffer(peer.photo.small, { abortSignal: signal }), timedOut]));
  }
}
