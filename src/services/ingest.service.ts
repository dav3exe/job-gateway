import type { Logger } from 'pino';
import type { Chat } from '../generated/prisma/client.js';
import type { GatewayEvents } from '../lib/events.js';
import type { PrismaClient } from '../lib/prisma.js';
import { createChat, findChatsByJids, mergeChats, noteMessageTime, updateChat } from '../models/chat.model.js';
import { applyEdit, applyRevoke, hasMessage, insertMessageOnce } from '../models/message.model.js';
import type {
  ChatRef,
  MediaKind,
  MediaRef,
  MessageOrigin,
  NormalizedEvent,
} from '../schemas/normalized-event.schema.js';

export interface IngestRules {
  /** Groups whose name contains this (case-insensitive) become monitored job sources. Empty = none. */
  targetGroupName: string;
  /** A 1:1 message with exactly this text (ignoring case, spaces, punctuation) marks that chat as "self". */
  selfMarker: string;
}

export interface IngestOptions {
  /** Encrypts a media reference for storage. Without it, media references are not kept. */
  sealMediaRef?: (ref: MediaRef) => string;
  /** Media kinds worth downloading (images for OCR, documents for job descriptions). */
  downloadKinds?: ReadonlySet<MediaKind>;
  /** Notified for each newly stored message (live events stream). */
  events?: GatewayEvents;
}

/** What the linked number's own chat is called; the dashboard knows it by this (dashboard/src/lib/job-view.ts). */
export const OWN_CHAT_NAME = 'Yourself';

const DEFAULT_DOWNLOAD_KINDS: ReadonlySet<MediaKind> = new Set(['image', 'document']);

export interface IngestStats {
  stored: number;
  duplicates: number;
  mediaAttached: number;
  edited: number;
  revoked: number;
  unmonitored: number;
  /** Sent again by the app after the owner cleared them. */
  cleared: number;
  missingTarget: number;
}

const emptyStats = (): IngestStats => ({
  stored: 0,
  duplicates: 0,
  mediaAttached: 0,
  edited: 0,
  revoked: 0,
  unmonitored: 0,
  cleared: 0,
  missingTarget: 0,
});

/**
 * Decides what is kept. Every chat is discovered (so it can be selected later), but message
 * content is stored only for monitored chats. Safe to call with the same events repeatedly.
 */
export class IngestService {
  /** The linked WhatsApp number's own identities, once it has connected. */
  private ownJids = new Set<string>();

  constructor(
    private readonly prisma: PrismaClient,
    private readonly rules: IngestRules,
    private readonly logger: Logger,
    private readonly options: IngestOptions = {},
  ) {}

  /** Records chats from history sync or the group list, applying the target-group rule. */
  async upsertChats(refs: ChatRef[]): Promise<void> {
    for (const ref of refs) await this.resolveChat(ref);
  }

  async ingest(events: NormalizedEvent[], origin: MessageOrigin): Promise<IngestStats> {
    const stats = emptyStats();
    for (const event of events) {
      let chat = await this.resolveChat(event.chat);

      if (event.kind === 'message' && this.isSelfMarker(chat, event.fromMe, event.text)) {
        chat = await updateChat(this.prisma, chat.id, { role: 'self', monitored: true });
        this.logger.info({ chatId: chat.id }, 'Self contact marked by marker message');
      }

      if (!chat.monitored) {
        stats.unmonitored += 1;
        continue;
      }

      if (event.kind === 'message') {
        // Cleared by the owner, and only here because the app sent it again. A kept post still goes on, for its media.
        const cleared = origin !== 'live' && chat.clearedThrough !== null && event.sentAt <= chat.clearedThrough;
        if (cleared && !(await hasMessage(this.prisma, chat.id, event.waMessageId))) {
          stats.cleared += 1;
          continue;
        }
        const { outcome, id } = await insertMessageOnce(this.prisma, {
          ...this.mediaFields(event.mediaRef),
          chatId: chat.id,
          waMessageId: event.waMessageId,
          senderJid: event.senderJid,
          senderAltJid: event.senderAltJid,
          fromMe: event.fromMe,
          type: event.type,
          text: event.text,
          isForwarded: event.isForwarded,
          quotedWaMessageId: event.quotedWaMessageId,
          sentAt: event.sentAt,
          origin,
          media: event.media,
        });
        if (outcome === 'created') {
          stats.stored += 1;
          await noteMessageTime(this.prisma, chat.id, event.sentAt);
          if (id) {
            this.options.events?.emit('message.stored', {
              messageId: id,
              chatId: chat.id,
              chatRole: chat.role,
              type: event.type,
              origin,
            });
          }
        } else if (outcome === 'duplicate-media-attached') {
          stats.mediaAttached += 1;
        } else {
          stats.duplicates += 1;
        }
      } else if (event.kind === 'edit') {
        const count = await applyEdit(this.prisma, chat.id, event.targetWaMessageId, event.text, event.editedAt);
        if (count > 0) stats.edited += 1;
        else stats.missingTarget += 1;
      } else {
        const count = await applyRevoke(this.prisma, chat.id, event.targetWaMessageId, event.deletedAt);
        if (count > 0) stats.revoked += 1;
        else stats.missingTarget += 1;
      }
    }
    return stats;
  }

  /** Kinds we download are queued ("pending"); others keep their reference but are "skipped". */
  private mediaFields(ref: MediaRef | undefined): { mediaHandle?: string; mediaStatus?: 'pending' | 'skipped' } {
    if (!ref || !this.options.sealMediaRef) return {};
    const kinds = this.options.downloadKinds ?? DEFAULT_DOWNLOAD_KINDS;
    return { mediaHandle: this.options.sealMediaRef(ref), mediaStatus: kinds.has(ref.kind) ? 'pending' : 'skipped' };
  }

  /**
   * The linked number's own chat, where the owner messages themselves to keep things for later. Always watched, like
   * Telegram's Saved Messages, and named the same for everyone. A number linked before this one keeps its messages.
   */
  async setOwnNumber(jids: string[]): Promise<void> {
    this.ownJids = new Set(jids);
    await this.seedSelf(jids);
    const [own] = await findChatsByJids(this.prisma, jids);
    if (!own) return;
    await this.prisma.chat.updateMany({ where: { name: OWN_CHAT_NAME, role: 'self', id: { not: own.id } }, data: { name: null } });
    if (own.name !== OWN_CHAT_NAME) await updateChat(this.prisma, own.id, { name: OWN_CHAT_NAME });
  }

  /** Marks the chat for these JIDs (LID and/or phone JID) as the owner's: their own number, or another one of theirs. */
  async seedSelf(jids: string[]): Promise<void> {
    const [primary, alt] = jids;
    if (!primary) return;
    const ref: ChatRef = { jid: primary, type: 'individual', ...(alt ? { altJid: alt } : {}) };
    const chat = await this.resolveChat(ref);
    if (chat.role !== 'self' || !chat.monitored) {
      await updateChat(this.prisma, chat.id, { role: 'self', monitored: true });
      this.logger.info({ chatId: chat.id }, 'Self contact seeded');
    }
  }

  /**
   * Finds the chat by either identity, creating it if new. WhatsApp can deliver the same 1:1 chat
   * under a LID or a phone JID, so both are kept on one row.
   */
  private async resolveChat(ref: ChatRef): Promise<Chat> {
    const jids = ref.altJid ? [ref.jid, ref.altJid] : [ref.jid];
    let matches = await findChatsByJids(this.prisma, jids);
    if (matches.length > 1) {
      // The same person stored under both identities (LID and phone JID): keep the oldest row.
      const [keep, ...rest] = matches;
      if (keep) {
        let merged = keep;
        for (const drop of rest) merged = await mergeChats(this.prisma, merged.id, drop.id);
        this.logger.info({ chatId: merged.id, merged: rest.length }, 'Merged chat stored under two identities');
        matches = [merged];
      }
    }
    const [existing] = matches;

    if (!existing) {
      const monitoredAsTarget = this.isTargetGroup(ref.type, ref.name);
      return createChat(this.prisma, {
        jid: ref.jid,
        type: ref.type,
        ...(ref.altJid ? { altJid: ref.altJid } : {}),
        ...(ref.name ? { name: ref.name } : {}),
        ...(monitoredAsTarget ? { monitored: true, role: 'job_source' as const } : {}),
      });
    }

    // TARGET_GROUP_NAME only applies when a group is first seen. After that, whether a chat is watched is
    // the owner's choice (dashboard or PATCH /api/chats/:id), and a later group sync must not undo it.
    const update: { altJid?: string; name?: string } = {};
    const newAlt = jids.find((jid) => jid !== existing.jid && jid !== existing.altJid);
    if (!existing.altJid && newAlt && matches.length === 1) update.altJid = newAlt;
    // WhatsApp gives the own chat the owner's profile name; ours says what it is.
    const own = jids.some((jid) => this.ownJids.has(jid));
    if (ref.name && ref.name !== existing.name && !own) update.name = ref.name;
    if (Object.keys(update).length === 0) return existing;
    return updateChat(this.prisma, existing.id, update);
  }

  private isTargetGroup(type: string, name: string | null | undefined): boolean {
    const wanted = this.rules.targetGroupName.trim().toLowerCase();
    return type === 'group' && wanted.length > 0 && (name ?? '').toLowerCase().includes(wanted);
  }

  private isSelfMarker(chat: Chat, fromMe: boolean, text: string | undefined): boolean {
    if (chat.role === 'self' || chat.type !== 'individual' || fromMe || !text) return false;
    return normalizeMarker(text) === normalizeMarker(this.rules.selfMarker);
  }
}

function normalizeMarker(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '');
}
