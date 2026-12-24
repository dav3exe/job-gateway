import type { Logger } from 'pino';
import { extractEmails, extractLinks } from '../lib/extract.js';
import type { GatewayEvents } from '../lib/events.js';
import { isUniqueViolation, type PrismaClient } from '../lib/prisma.js';
import { combinedText, fingerprint, REPOST_WINDOW_DAYS, repeatOf } from '../lib/job-text.js';
import { createJob } from '../models/job.model.js';

const JOB_WORDS =
  /\b(hiring|vacanc(?:y|ies)|jobs?|roles?|positions?|apply|application|cv|resumes?|recruit\w*|openings?|opportunit(?:y|ies)|intern(?:ship)?s?|salary|remote|hybrid|on-?site|full[- ]?time|part[- ]?time|contract|developers?|engineers?|managers?|officers?|analysts?|designers?|assistants?|executives?|graduates?|experience|qualifications?|requirements?|deadline)\b/gi;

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

/** The text two jobs are compared on: a chat job's message text, or a web job's link and listing text. */
function comparableText(job: { url: string | null; text: string | null; message: { text: string | null; ocrText: string | null } | null }): string {
  return job.message ? combinedText(job.message.text, job.message.ocrText) : combinedText(job.url, job.text);
}

/**
 * The job this text repeats, if any: the same fingerprint, or a reworded repost of a recent job
 * (the same specific apply link, or mostly the same words). Only original (non-duplicate) jobs are
 * compared, and for rewording only those from the last REPOST_WINDOW_DAYS. Covers chat and web jobs,
 * so a group post of a listing an agent already reported is caught, and the other way round.
 */
export async function findOriginalJob(prisma: PrismaClient, text: string, dedupeKey: string): Promise<{ id: string } | null> {
  const exact = await prisma.jobPost.findFirst({
    where: { dedupeKey, status: { not: 'duplicate' } },
    orderBy: { createdAt: 'asc' },
    select: { id: true },
  });
  if (exact) return exact;

  const repeats = repeatOf(text);
  const recent = await prisma.jobPost.findMany({
    where: { status: { not: 'duplicate' }, createdAt: { gte: new Date(Date.now() - REPOST_WINDOW_DAYS * 86_400_000) } },
    // Newest first: with more than 1000 jobs in the window, the oldest are the ones left out.
    orderBy: { createdAt: 'desc' },
    take: 1000,
    select: { id: true, url: true, text: true, message: { select: { text: true, ocrText: true } } },
  });
  for (const job of recent) if (repeats(comparableText(job))) return { id: job.id };
  return null;
}

/** Turns eligible messages into job entries: job-group posts and jobs forwarded from the self number. */
export class JobService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly logger: Logger,
    private readonly events?: GatewayEvents,
  ) {}

  async detectNew(limit = 100): Promise<{ created: number; duplicates: number; notJobs: number }> {
    // Oldest first, so the original post is listed and later reposts point at it.
    const candidates = await this.prisma.message.findMany({
      where: {
        processingStatus: 'none',
        job: null,
        deletedAt: null,
        ocrStatus: { not: 'pending' },
        transcriptStatus: { not: 'pending' },
        chat: { monitored: true },
        AND: [
          // A post with its own text does not wait while its image download is tried again ("try 1: ..."):
          // its text is judged now, as a post whose image failed always was. An image-only post waits.
          { OR: [{ mediaStatus: { not: 'pending' } }, { mediaError: { startsWith: 'try ' }, text: { not: null }, NOT: { text: '' } }] },
          { OR: [{ chat: { role: 'job_source' } }, { chat: { role: 'self' }, isForwarded: true }] },
        ],
      },
      orderBy: [{ sentAt: 'asc' }, { id: 'asc' }],
      take: limit,
      select: { id: true, text: true, ocrText: true, transcript: true, sentAt: true, chat: { select: { id: true, role: true } } },
    });

    const stats = { created: 0, duplicates: 0, notJobs: 0 };
    for (const message of candidates) {
      const text = combinedText(message.text, message.ocrText, message.transcript);
      if (looksLikeJob(text)) {
        const dedupeKey = fingerprint(text);
        const original = await findOriginalJob(this.prisma, text, dedupeKey);
        const job = await createJob(
          this.prisma,
          {
            messageId: message.id,
            origin: 'chat',
            dedupeKey,
            ...(original ? { status: 'duplicate', duplicateOfId: original.id } : {}),
          },
          { chatId: message.chat.id },
        ).catch((error: unknown) => {
          // The agent listed this message (POST /api/jobs with messageId) after the candidates were read: keep its job.
          if (isUniqueViolation(error)) return null;
          throw error;
        });
        if (!job) {
          // Already listed by the agent; nothing new to count.
        } else if (original) {
          stats.duplicates += 1;
        } else {
          stats.created += 1;
          this.events?.emit('job.created', {
            jobId: job.id,
            messageId: message.id,
            sourceId: null,
            source: message.chat.role,
            sentAt: message.sentAt.toISOString(),
          });
        }
      } else {
        stats.notJobs += 1;
      }
      await this.prisma.message.update({ where: { id: message.id }, data: { processingStatus: 'done' } });
    }
    if (stats.created + stats.duplicates > 0) this.logger.info(stats, 'Job posts detected');
    return stats;
  }
}
