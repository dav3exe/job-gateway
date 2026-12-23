import makeWASocket, {
  Browsers,
  DisconnectReason,
  downloadContentFromMessage,
  type BaileysEventMap,
  type WAMessage,
  type WASocket,
  jidNormalizedUser,
} from '@whiskeysockets/baileys';
import pino, { type Logger } from 'pino';
import qrcode from 'qrcode-terminal';
import { desktopPort } from '../lib/desktop-port.js';
import { guardedFetch } from '../lib/guarded-fetch.js';
import type { PrismaClient } from '../lib/prisma.js';
import type { ChatRef, MediaRef, MessageOrigin, NormalizedEvent } from '../schemas/normalized-event.schema.js';
import { useDatabaseAuthState } from './baileys-auth-store.js';
import { chatRefFromHistoryChat, normalizeMessage } from './normalize.js';
import type { ConnectionStatus, GatewaySink, HistoryAnchor, WhatsappAdapter } from './whatsapp-adapter.js';

export interface BaileysAdapterOptions {
  prisma: PrismaClient;
  encryptionKey: Buffer;
  logger: Logger;
  baileysLogLevel: string;
  syncFullHistory: boolean;
  sink: GatewaySink;
  /**
   * Called when the connection cannot continue. needsUser is true when restarting will not help
   * (the device was unlinked, or another instance took over); a supervisor should then stop.
   */
  onFatal: (reason: string, needsUser: boolean) => void;
}

const MAX_BACKOFF_MS = 30_000;
/** How long to wait for WhatsApp to answer a picture request. */
const PICTURE_TIMEOUT_MS = 10_000;

/**
 * WhatsApp's answer when there is no picture to give: none set (404), or hidden from this account (401,
 * 403). Baileys puts the code in `data`.
 */
function isNoPictureError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('data' in error)) return false;
  const code = error.data;
  return code === 404 || code === 401 || code === 403;
}

/** Read-only WhatsApp connection through Baileys. Never sends messages. */
export class BaileysAdapter implements WhatsappAdapter {
  private socket: WASocket | undefined;
  private currentStatus: ConnectionStatus = 'starting';
  /** The QR code waiting to be scanned, in memory only (never stored or logged). */
  private linkCode: { code: string; issuedAt: Date } | null = null;
  private reconnectAttempt = 0;
  private reconnectTimer: NodeJS.Timeout | undefined;
  private stopping = false;
  /** Serialises all sink calls so history chats are stored before their messages. */
  private queue: Promise<void> = Promise.resolve();
  private readonly baileysLogger: Logger;

  constructor(private readonly options: BaileysAdapterOptions) {
    // Baileys' own logs can contain raw JIDs, so they default to silent.
    this.baileysLogger = pino({ level: options.baileysLogLevel });
  }

  pendingLinkCode(): { code: string; issuedAt: Date } | null {
    return this.linkCode;
  }

  status(): ConnectionStatus {
    return this.currentStatus;
  }

  async start(): Promise<void> {
    const { prisma, encryptionKey, logger, syncFullHistory } = this.options;
    const auth = await useDatabaseAuthState(prisma, encryptionKey, this.baileysLogger);
    this.currentStatus = 'connecting';

    const socket = makeWASocket({
      auth: auth.state,
      logger: this.baileysLogger,
      browser: Browsers.windows('Desktop'),
      syncFullHistory,
      markOnlineOnConnect: false,
    });
    this.socket = socket;

    socket.ev.process(async (events) => {
      if (events['creds.update']) await auth.saveCreds();
      if (events['connection.update']) await this.handleConnection(events['connection.update'], socket, auth.clear);
      if (events['messaging-history.set']) this.handleHistory(events['messaging-history.set']);
      if (events['messages.upsert']) this.handleUpsert(events['messages.upsert']);
    });
    logger.info('WhatsApp connection starting');
  }

  async requestOlderMessages(anchor: HistoryAnchor, count: number): Promise<void> {
    if (!this.socket || this.currentStatus !== 'open') throw new Error('WhatsApp is not connected.');
    // The protocol field is oldestMsgTimestampMs, so the anchor time is sent in milliseconds.
    await this.socket.fetchMessageHistory(
      count,
      { remoteJid: anchor.chatJid, id: anchor.waMessageId, fromMe: anchor.fromMe },
      anchor.sentAt.getTime(),
    );
  }

  /**
   * The chat's small picture (group, channel or contact photo), or null when it has none or hides it. A
   * 1:1 chat is tried under its other identity too. Rejects when WhatsApp is not connected or does not
   * answer, so the caller tries again later. The signed picture link is never logged.
   */
  async fetchChatPicture(chat: { jid: string; altJid: string | null; type: string }, maxBytes: number): Promise<Buffer | null> {
    const socket = this.socket;
    if (!socket || this.currentStatus !== 'open') throw new Error('WhatsApp is not connected.');
    let link: string | undefined;
    for (const jid of [chat.jid, chat.altJid].filter((value): value is string => Boolean(value))) {
      try {
        link = await socket.profilePictureUrl(jid, 'preview', PICTURE_TIMEOUT_MS);
      } catch (error) {
        if (!isNoPictureError(error)) throw error;
      }
      if (link) break;
    }
    if (!link && chat.type === 'channel') {
      const metadata = await socket.newsletterMetadata('jid', chat.jid);
      link = metadata?.picture?.url ?? undefined;
    }
    if (!link) return null;
    const response = await guardedFetch(link, { maxBytes, accept: 'image/*', timeoutMs: PICTURE_TIMEOUT_MS });
    if (response.status === 404 || response.status === 410) return null;
    if (response.status < 200 || response.status >= 300) throw new Error(`WhatsApp's picture server answered ${String(response.status)}.`);
    return response.body;
  }

  async downloadMedia(ref: MediaRef, maxBytes: number): Promise<Buffer> {
    const stream = await downloadContentFromMessage(
      {
        mediaKey: Buffer.from(ref.mediaKey, 'base64'),
        directPath: ref.directPath ?? null,
        url: ref.url ?? null,
      },
      ref.kind,
    );
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of stream) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
      size += buffer.length;
      if (size > maxBytes) {
        stream.destroy();
        throw new Error(`File is larger than ${String(Math.round(maxBytes / 1_048_576))} MB.`);
      }
      chunks.push(buffer);
    }
    return Buffer.concat(chunks);
  }

  async logout(): Promise<void> {
    if (!this.socket) throw new Error('WhatsApp is not connected.');
    // Triggers a loggedOut close, which clears the stored session and calls onFatal.
    await this.socket.logout();
  }

  async stop(): Promise<void> {
    this.stopping = true;
    clearTimeout(this.reconnectTimer);
    await this.queue;
    await this.socket?.end(undefined);
    this.currentStatus = 'closed';
  }

  /** Closes the connection without unlinking, and keeps it closed (no reconnect) until resume(). */
  async pause(): Promise<void> {
    await this.stop();
    this.socket = undefined;
    this.linkCode = null;
    this.currentStatus = 'paused';
  }

  /** Connects again with the saved link; WhatsApp then delivers what arrived while paused (as offline messages). */
  async resume(): Promise<void> {
    if (this.currentStatus !== 'paused') return;
    this.stopping = false;
    this.reconnectAttempt = 0;
    await this.start();
  }

  private enqueue(task: () => Promise<void>): void {
    this.queue = this.queue.then(task).catch((error: unknown) => {
      this.options.logger.error({ err: error }, 'Failed to store WhatsApp data');
    });
  }

  private handleUpsert(payload: BaileysEventMap['messages.upsert']): void {
    // "append" is what WhatsApp hands over after the gateway was offline.
    const origin: MessageOrigin = payload.type === 'notify' ? 'live' : 'offline';
    const events = this.normalizeAll(payload.messages);
    if (events.length === 0) return;
    this.enqueue(() => this.options.sink.onEvents(events, origin));
  }

  private handleHistory(payload: BaileysEventMap['messaging-history.set']): void {
    const chats = payload.chats.flatMap((chat) => chatRefFromHistoryChat(chat) ?? []);
    const events = this.normalizeAll(payload.messages);
    this.options.logger.info(
      { chats: chats.length, messages: payload.messages.length, usable: events.length, syncType: payload.syncType },
      'History batch received',
    );
    this.enqueue(async () => {
      await this.options.sink.onChats(chats);
      if (events.length > 0) await this.options.sink.onEvents(events, 'history');
    });
  }

  private normalizeAll(messages: WAMessage[]): NormalizedEvent[] {
    const events: NormalizedEvent[] = [];
    const skipped: Record<string, number> = {};
    for (const message of messages) {
      const result = normalizeMessage(message);
      if (result.ok) events.push(result.event);
      else skipped[result.reason] = (skipped[result.reason] ?? 0) + 1;
    }
    if (Object.keys(skipped).length > 0) this.options.logger.debug({ skipped }, 'Messages skipped');
    return events;
  }

  private async handleConnection(
    update: BaileysEventMap['connection.update'],
    socket: WASocket,
    clearAuth: () => Promise<void>,
  ): Promise<void> {
    const { logger } = this.options;
    // A closed socket's last events can arrive after pause() or a reconnect replaced it: only the current one counts.
    if (socket !== this.socket) return;
    if (update.qr) {
      this.linkCode = { code: update.qr, issuedAt: new Date() };
      // In the desktop app the output goes to a log file, and a live link code must not be written to disk:
      // the app shows it in its window (GET /api/session/link-code) instead.
      if (desktopPort()) {
        logger.info('WhatsApp is waiting to be linked: open Link WhatsApp in the window');
      } else {
        logger.info('Scan this QR code (or link from the dashboard): WhatsApp > Linked devices > Link a device');
        qrcode.generate(update.qr, { small: true });
      }
    }

    if (update.connection === 'open') {
      this.linkCode = null;
      this.currentStatus = 'open';
      this.reconnectAttempt = 0;
      logger.info({ newLogin: update.isNewLogin === true }, 'WhatsApp connected');
      const own = ownJids(socket.user);
      if (own.length > 0) this.enqueue(async () => this.options.sink.onOwnNumber?.(own));
      this.enqueue(() => this.syncGroups(socket));
      this.options.sink.onConnected?.();
      return;
    }
    if (update.connection !== 'close' || this.stopping) return;

    this.currentStatus = 'closed';
    const statusCode = statusCodeOf(update.lastDisconnect?.error);
    if (statusCode === DisconnectReason.loggedOut) {
      this.currentStatus = 'logged_out';
      this.linkCode = null;
      // The linked device was removed on the phone. The stored keys are now useless.
      await clearAuth();
      this.options.onFatal('Logged out: the linked device was removed. Restart to link again.', true);
      return;
    }
    if (statusCode === DisconnectReason.connectionReplaced) {
      this.options.onFatal('Another instance connected with this session. Stop it first.', true);
      return;
    }

    // 515 restartRequired is expected once, right after a QR scan.
    const delay =
      statusCode === DisconnectReason.restartRequired ? 0 : Math.min(MAX_BACKOFF_MS, 1_000 * 2 ** this.reconnectAttempt);
    this.reconnectAttempt += 1;
    logger.warn({ statusCode, delayMs: delay }, 'WhatsApp connection closed, reconnecting');
    this.reconnectTimer = setTimeout(() => {
      if (this.stopping) return;
      this.start().catch((error: unknown) => {
        this.options.onFatal(`Reconnect failed: ${error instanceof Error ? error.message : 'unknown error'}`, false);
      });
    }, delay);
  }

  /** Group names come from here for groups that are not in history. */
  private async syncGroups(socket: WASocket): Promise<void> {
    const groups = await socket.groupFetchAllParticipating();
    const refs: ChatRef[] = Object.values(groups).map((group) => ({ jid: group.id, type: 'group', name: group.subject }));
    await this.options.sink.onChats(refs);
    this.options.logger.info({ groups: refs.length }, 'Group list synced');
  }
}

/** The account's phone and LID identities, without the device number ("123:4@lid" is "123@lid"). */
export function ownJids(user: { id: string; lid?: string } | undefined): string[] {
  const jids = [user?.id, user?.lid].filter((jid): jid is string => Boolean(jid)).map((jid) => jidNormalizedUser(jid));
  return [...new Set(jids.filter(Boolean))];
}

function statusCodeOf(error: unknown): number | undefined {
  if (
    typeof error === 'object' &&
    error !== null &&
    'output' in error &&
    typeof error.output === 'object' &&
    error.output !== null &&
    'statusCode' in error.output &&
    typeof error.output.statusCode === 'number'
  ) {
    return error.output.statusCode;
  }
  return undefined;
}
