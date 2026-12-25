import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Logger } from 'pino';
import { safeReason } from '../lib/errors.js';
import { openMediaRef } from '../lib/media-ref.js';
import type { PrismaClient } from '../lib/prisma.js';
import { mediaInfoSchema } from '../schemas/normalized-event.schema.js';
import type { WhatsappAdapter } from '../whatsapp/whatsapp-adapter.js';

export interface MediaOptions {
  encryptionKey: Buffer;
  /** Folder for downloaded files. Files are named by message id only. */
  mediaDir: string;
  maxBytes: number;
  /**
   * Which chat apps can download right now. A turned-off (WHATSAPP_ENABLED=false) or paused app's queued
   * files stay pending, so they download once it is back, instead of failing for good. Default: both.
   */
  canDownload?: () => { whatsapp: boolean; telegram: boolean };
}

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'application/pdf': 'pdf',
  'audio/ogg': 'ogg',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
};

/** A failed download is tried this many times in all, this far apart, before it is marked failed for good. */
const MEDIA_TRIES = 3;
const RETRY_AFTER_MS = 5 * 60_000;

export function extensionFor(mimetype: string | undefined): string {
  if (!mimetype) return 'bin';
  return EXTENSIONS[mimetype.split(';')[0]?.trim() ?? ''] ?? 'bin';
}

/** Downloads queued media for monitored chats into the local media folder. */
export class MediaService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly whatsapp: Pick<WhatsappAdapter, 'downloadMedia'>,
    private readonly options: MediaOptions,
    private readonly logger: Logger,
  ) {}

  /** Rows whose last try failed, by id, with when they may be tried again (in this run of the gateway). */
  private readonly retryAt = new Map<string, number>();

  async processPending(limit = 10, now = Date.now()): Promise<{ downloaded: number; failed: number }> {
    const apps = this.options.canDownload?.() ?? { whatsapp: true, telegram: true };
    if (!apps.whatsapp && !apps.telegram) return { downloaded: 0, failed: 0 };
    const telegramChats = { startsWith: 'tg:' };
    for (const [id, at] of this.retryAt) if (at <= now) this.retryAt.delete(id);
    const where = {
      mediaStatus: 'pending',
      deletedAt: null,
      chat:
        apps.whatsapp && apps.telegram
          ? { monitored: true }
          : apps.telegram
            ? { monitored: true, jid: telegramChats }
            : { monitored: true, NOT: { jid: telegramChats } },
    };
    const orderBy = [{ sentAt: 'desc' as const }, { id: 'desc' as const }];
    // Waiting rows are skipped here, not in the query: a list of ids in "notIn" breaks past SQLite's limit on
    // values in one query. Taking that many more ids still leaves `limit` rows that are not waiting, if there are.
    const ids = await this.prisma.message.findMany({ where, orderBy, take: limit + this.retryAt.size, select: { id: true } });
    const chosen = ids.filter((row) => !this.retryAt.has(row.id)).slice(0, limit).map((row) => row.id);
    if (chosen.length === 0) return { downloaded: 0, failed: 0 };
    const rows = await this.prisma.message.findMany({
      where: { id: { in: chosen } },
      orderBy,
      select: { id: true, mediaHandle: true, media: true, mediaError: true },
    });
    if (rows.length === 0) return { downloaded: 0, failed: 0 };
    await mkdir(this.options.mediaDir, { recursive: true });

    let downloaded = 0;
    let failed = 0;
    for (const row of rows) {
      try {
        if (!row.mediaHandle) throw new Error('No media reference stored.');
        const ref = openMediaRef(row.mediaHandle, this.options.encryptionKey);
        const info = mediaInfoSchema.safeParse(row.media);
        const mimetype = info.success ? info.data.mimetype : undefined;
        const file = await this.whatsapp.downloadMedia(ref, this.options.maxBytes);
        const fileName = `${row.id}.${extensionFor(mimetype)}`;
        await writeFile(join(this.options.mediaDir, fileName), file);
        await this.prisma.message.update({
          where: { id: row.id },
          data: {
            mediaStatus: 'downloaded',
            mediaPath: fileName,
            mediaError: null,
            // Images go through OCR and voice notes through transcription; documents are served as files.
            ocrStatus: ref.kind === 'image' ? 'pending' : 'none',
            transcriptStatus: ref.kind === 'audio' ? 'pending' : 'none',
          },
        });
        downloaded += 1;
      } catch (error) {
        failed += 1;
        const reason = safeReason(error);
        // The tries so far are kept in mediaError ("try 1: ..."), so a restart does not start the count again. Until
        // the last try the row stays pending, so job detection waits for a flyer-only post's image.
        const tries = Number(/^try (\d+): /.exec(row.mediaError ?? '')?.[1] ?? 0) + 1;
        const last = tries >= MEDIA_TRIES;
        if (!last) this.retryAt.set(row.id, now + RETRY_AFTER_MS);
        await this.prisma.message.update({
          where: { id: row.id },
          data: last ? { mediaStatus: 'failed', mediaError: reason } : { mediaError: `try ${String(tries)}: ${reason}` },
        });
        this.logger.warn({ messageId: row.id, reason }, 'Media download failed');
      }
    }
    return { downloaded, failed };
  }
}
