import type { Logger } from 'pino';
import type { PrismaClient } from '../lib/prisma.js';
import type { ChatRole } from '../models/chat.model.js';
import { countMessages, findOldestMessage } from '../models/message.model.js';
import type { WhatsappAdapter } from '../whatsapp/whatsapp-adapter.js';

export interface BackfillOptions {
  /** Maximum requests per chat. Each request asks for up to pageSize older messages. */
  maxPages: number;
  pageSize: number;
  /** How long to wait for the phone to answer one request before deciding there is nothing older. */
  waitMs: number;
  pollMs: number;
  /** Pause between requests, so the phone is not asked in a tight loop. */
  pauseMs: number;
}

export type BackfillStopReason = 'no-older-messages' | 'page-limit' | 'empty-chat';

export interface BackfillResult {
  chatId: string;
  pages: number;
  added: number;
  stoppedBecause: BackfillStopReason;
  oldestAt: Date | null;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Pulls older messages for monitored chats, one page at a time, anchored on the oldest stored message.
 * Answers arrive asynchronously through the normal ingest path, so this only watches the database.
 */
export class BackfillService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly whatsapp: Pick<WhatsappAdapter, 'requestOlderMessages'>,
    private readonly logger: Logger,
  ) {}

  async backfillRole(role: ChatRole, options: BackfillOptions): Promise<BackfillResult[]> {
    const chats = await this.prisma.chat.findMany({ where: { monitored: true, role }, select: { id: true, jid: true } });
    const results: BackfillResult[] = [];
    for (const chat of chats) results.push(await this.backfillChat(chat, options));
    return results;
  }

  /**
   * Messages stored before media references were kept (M2) cannot be downloaded. Asking the phone
   * for the messages before the newest one resends them with their references, which ingest attaches.
   *
   * Asked once per chat. The phone answers with an on-demand sync (and a "finished syncing" notice),
   * and the window it resends only moves forward as new posts arrive, so a second try cannot recover
   * anything the first one missed.
   */
  async refreshMissingMedia(pageSize = 50): Promise<number> {
    const chats = await this.prisma.chat.findMany({
      where: {
        monitored: true,
        mediaRefreshAt: null,
        messages: { some: { type: { in: ['image', 'document'] }, mediaHandle: null, deletedAt: null } },
      },
      select: { id: true, jid: true, altJid: true },
    });
    for (const chat of chats) {
      const newest = await this.prisma.message.findFirst({
        where: { chatId: chat.id },
        orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
        select: { waMessageId: true, fromMe: true, sentAt: true },
      });
      if (!newest) continue;
      // A 1:1 chat may only be answered under one of its two identities (LID or phone JID), so ask under both.
      for (const chatJid of [chat.jid, chat.altJid]) {
        if (!chatJid) continue;
        await this.whatsapp.requestOlderMessages({ chatJid, ...newest }, pageSize);
      }
      await this.prisma.chat.update({ where: { id: chat.id }, data: { mediaRefreshAt: new Date() } });
      this.logger.info({ chatId: chat.id, identities: chat.altJid ? 2 : 1 }, 'Requested resend of messages missing media references');
    }
    return chats.length;
  }

  async backfillChat(chat: { id: string; jid: string }, options: BackfillOptions): Promise<BackfillResult> {
    let added = 0;
    let pages = 0;
    let stoppedBecause: BackfillStopReason = 'page-limit';

    while (pages < options.maxPages) {
      const anchor = await findOldestMessage(this.prisma, chat.id);
      if (!anchor) {
        stoppedBecause = 'empty-chat';
        break;
      }
      const before = await countMessages(this.prisma, chat.id);
      await this.whatsapp.requestOlderMessages({ chatJid: chat.jid, ...anchor }, options.pageSize);
      pages += 1;

      const gotOlder = await this.waitForOlderThan(chat.id, anchor.sentAt, options);
      added += (await countMessages(this.prisma, chat.id)) - before;
      this.logger.info({ chatId: chat.id, page: pages, gotOlder, addedSoFar: added }, 'Backfill page');
      if (!gotOlder) {
        stoppedBecause = 'no-older-messages';
        break;
      }
      await sleep(options.pauseMs);
    }

    const oldest = await findOldestMessage(this.prisma, chat.id);
    return { chatId: chat.id, pages, added, stoppedBecause, oldestAt: oldest?.sentAt ?? null };
  }

  /** True once a message older than the anchor is stored and the batch has finished arriving. */
  private async waitForOlderThan(chatId: string, anchorAt: Date, options: BackfillOptions): Promise<boolean> {
    const deadline = Date.now() + options.waitMs;
    while (Date.now() < deadline) {
      const oldest = await findOldestMessage(this.prisma, chatId);
      if (oldest && oldest.sentAt < anchorAt) {
        // A history batch is stored one row at a time; wait until the count stops moving.
        let previous = -1;
        let current = await countMessages(this.prisma, chatId);
        while (current !== previous) {
          await sleep(options.pollMs);
          previous = current;
          current = await countMessages(this.prisma, chatId);
        }
        return true;
      }
      await sleep(options.pollMs);
    }
    return false;
  }
}
