import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { Logger } from 'pino';
import type { Prisma, PrismaClient } from '../lib/prisma.js';
import { refreshMessageTimes } from '../models/chat.model.js';
import type { JobStatus } from '../schemas/api.schema.js';

/**
 * Jobs in these states are a record of what was done (kept, applied to, or reached out to), so their posts
 * outlive the retention window.
 */
export const KEEP_JOB_STATUSES: readonly JobStatus[] = ['shortlisted', 'applied', 'contacted', 'replied'];
const BATCH = 500;
const DAY_MS = 86_400_000;

export interface RetentionResult {
  deletedMessages: number;
  deletedFiles: number;
}

/** The one rule for which messages a sweep deletes, shared by the sweep and its preview so they cannot differ. */
export function expiredMessagesWhere(retentionDays: number, now: Date): Prisma.MessageWhereInput {
  return {
    sentAt: { lt: new Date(now.getTime() - retentionDays * DAY_MS) },
    NOT: { job: { status: { in: [...KEEP_JOB_STATUSES] } } },
  };
}

/**
 * Deletes stored messages (and their media files) older than the retention window, then removes
 * media files no message points at any more. Chats themselves are kept.
 */
export class RetentionService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly mediaDir: string,
    private readonly logger: Logger,
  ) {}

  /** What a sweep with this window would delete now: messages, and media files of those messages. */
  async preview(retentionDays: number, now = new Date()): Promise<RetentionResult> {
    if (retentionDays <= 0) return { deletedMessages: 0, deletedFiles: 0 };
    const where = expiredMessagesWhere(retentionDays, now);
    const [deletedMessages, deletedFiles] = await Promise.all([
      this.prisma.message.count({ where }),
      this.prisma.message.count({ where: { AND: [where, { mediaPath: { not: null } }] } }),
    ]);
    return { deletedMessages, deletedFiles };
  }

  async sweep(retentionDays: number, now = new Date()): Promise<RetentionResult> {
    if (retentionDays <= 0) return { deletedMessages: 0, deletedFiles: 0 };
    const where = expiredMessagesWhere(retentionDays, now);
    let deletedMessages = 0;
    const touchedChats = new Set<string>();

    for (;;) {
      const batch = await this.prisma.message.findMany({ where, select: { id: true, chatId: true }, take: BATCH });
      if (batch.length === 0) break;
      for (const row of batch) touchedChats.add(row.chatId);
      // Job rows for these messages go with them (onDelete: Cascade).
      const result = await this.prisma.message.deleteMany({ where: { id: { in: batch.map((row) => row.id) } } });
      deletedMessages += result.count;
      if (batch.length < BATCH) break;
    }

    // Usually old messages only, so the newest message times rarely move; this keeps them true when they do.
    await refreshMessageTimes(this.prisma, [...touchedChats]);
    const deletedFiles = await this.removeOrphanFiles();
    if (deletedMessages + deletedFiles > 0) {
      this.logger.info({ deletedMessages, deletedFiles, retentionDays }, 'Retention sweep done');
    }
    return { deletedMessages, deletedFiles };
  }

  /** Files in the media folder that no stored message refers to. */
  private async removeOrphanFiles(): Promise<number> {
    let files: string[];
    try {
      files = await readdir(this.mediaDir);
    } catch {
      return 0;
    }
    const referenced = new Set(
      (await this.prisma.message.findMany({ where: { mediaPath: { not: null } }, select: { mediaPath: true } }))
        .map((row) => row.mediaPath)
        .filter((path): path is string => path !== null),
    );
    let removed = 0;
    for (const file of files) {
      if (referenced.has(file)) continue;
      await rm(join(this.mediaDir, file), { force: true });
      removed += 1;
    }
    return removed;
  }
}
