import { createHash } from 'node:crypto';
import type { Logger } from 'pino';
import { extractEmails, extractLinks } from '../lib/extract.js';
import type { PrismaClient } from '../lib/prisma.js';

const JOB_WORDS =
  /\b(hiring|vacanc(?:y|ies)|jobs?|roles?|positions?|apply|application|cv|resumes?|recruit\w*|openings?|opportunit(?:y|ies)|intern(?:ship)?s?|salary|remote|hybrid|on-?site|full[- ]?time|part[- ]?time|contract|developers?|engineers?|managers?|officers?|analysts?|designers?|assistants?|executives?|graduates?|experience|qualifications?|requirements?|deadline)\b/gi;

/** The text a job decision is based on: the message text plus any text read from its image. */
export function combinedText(text: string | null, ocrText: string | null): string {
  return [text, ocrText].filter((part): part is string => Boolean(part?.trim())).join('\n\n');
}

/**
 * Cheap first filter so chatter ("thanks", "is this still open?") does not become a job.
 * Deliberately generous: the job session makes the real decision and can mark posts "skipped".
 */
export function looksLikeJob(text: string): boolean {
  if (text.trim().length < 60) return false;
  const words = new Set((text.match(JOB_WORDS) ?? []).map((word) => word.toLowerCase()));
  const hasContact = extractLinks(text).length > 0 || extractEmails(text).length > 0;
  return words.size >= 3 || (words.size >= 1 && hasContact);
}

/** Same post pasted again (even with different spacing or emoji) gives the same fingerprint. */
export function fingerprint(text: string): string {
  const normalized = text
    .toLowerCase()
    .replace(/[^a-z0-9@.]+/g, ' ')
    .trim();
  return `text:${createHash('sha256').update(normalized).digest('hex').slice(0, 24)}`;
}

/** Turns eligible messages into job entries: job-group posts and jobs forwarded from the self number. */
export class JobService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly logger: Logger,
  ) {}

  async detectNew(limit = 100): Promise<{ created: number; duplicates: number; notJobs: number }> {
    // Oldest first, so the original post is listed and later reposts point at it.
    const candidates = await this.prisma.message.findMany({
      where: {
        processingStatus: 'none',
        job: null,
        deletedAt: null,
        mediaStatus: { not: 'pending' },
        ocrStatus: { not: 'pending' },
        chat: { monitored: true },
        OR: [{ chat: { role: 'job_source' } }, { chat: { role: 'self' }, isForwarded: true }],
      },
      orderBy: [{ sentAt: 'asc' }, { id: 'asc' }],
      take: limit,
      select: { id: true, text: true, ocrText: true },
    });

    const stats = { created: 0, duplicates: 0, notJobs: 0 };
    for (const message of candidates) {
      const text = combinedText(message.text, message.ocrText);
      if (looksLikeJob(text)) {
        const dedupeKey = fingerprint(text);
        const original = await this.prisma.jobPost.findFirst({
          where: { dedupeKey, status: { not: 'duplicate' } },
          orderBy: { createdAt: 'asc' },
          select: { id: true },
        });
        await this.prisma.jobPost.create({
          data: {
            messageId: message.id,
            dedupeKey,
            ...(original ? { status: 'duplicate', duplicateOfId: original.id } : {}),
          },
        });
        if (original) stats.duplicates += 1;
        else stats.created += 1;
      } else {
        stats.notJobs += 1;
      }
      await this.prisma.message.update({ where: { id: message.id }, data: { processingStatus: 'done' } });
    }
    if (stats.created + stats.duplicates > 0) this.logger.info(stats, 'Job posts detected');
    return stats;
  }
}
