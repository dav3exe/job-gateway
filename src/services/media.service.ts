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

  async processPending(limit = 10): Promise<{ downloaded: number; failed: number }> {
    const apps = this.options.canDownload?.() ?? { whatsapp: true, telegram: true };
    if (!apps.whatsapp && !apps.telegram) return { downloaded: 0, failed: 0 };
    const telegramChats = { startsWith: 'tg:' };
    const rows = await this.prisma.message.findMany({
      where: {
        mediaStatus: 'pending',
        deletedAt: null,
        chat:
          apps.whatsapp && apps.telegram
            ? { monitored: true }
            : apps.telegram
              ? { monitored: true, jid: telegramChats }
              : { monitored: true, NOT: { jid: telegramChats } },
      },
      orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
      take: limit,
      select: { id: true, mediaHandle: true, media: true },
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
        await this.prisma.message.update({ where: { id: row.id }, data: { mediaStatus: 'failed', mediaError: reason } });
        this.logger.warn({ messageId: row.id, reason }, 'Media download failed');
      }
    }
    return { downloaded, failed };
  }
}
