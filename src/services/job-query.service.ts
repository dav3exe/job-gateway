import { Prisma } from '../generated/prisma/client.js';
import { decodeCursor, encodeCursor } from '../lib/cursor.js';
import { notFound } from '../lib/errors.js';
import { extractEmails, extractLinks } from '../lib/extract.js';
import { isUniqueViolation, type PrismaClient } from '../lib/prisma.js';
import type { GatewayEvents } from '../lib/events.js';
import type { Caller } from '../middleware/api-key.js';
import { countJobsByStatus, createJob, findJobById, findJobByUrl, findJobsPage, jobInclude, updateJob, type JobWithMessage } from '../models/job.model.js';
import type { CreateJobBody, ListJobsQuery, UpdateJobBody } from '../schemas/api.schema.js';
import { combinedText, findOriginalJob, fingerprint } from './job.service.js';
import { isTelegramJid } from '../telegram/normalize.js';

export interface JobDto {
  id: string;
  status: string;
  note: string | null;
  extracted: unknown;
  duplicateOfId: string | null;
  /** gateway (found in a chat) | agent | owner */
  createdBy: string;
  /** The website source an agent found it on, if it said. */
  sourceId: string | null;
  createdAt: string;
  updatedAt: string;
  statusChangedAt: string | null;
  post: {
    /** null for jobs an agent reported from a website. */
    messageId: string | null;
    /** job_source | self for chat jobs, website for jobs an agent reported. */
    source: string | null;
    /** The group's name, or the website source's name (else the listing's host). */
    chatName: string | null;
    /** whatsapp | telegram | web (an agent's website report) | email (a job alert email) */
    platform: string;
    type: string;
    text: string | null;
    ocrText: string | null;
    links: string[];
    emails: string[];
    isForwarded: boolean;
    /** When it was posted: the message time, or the listing's own date, else when it was reported. */
    sentAt: string;
    deletedAt: string | null;
    mediaUrl: string | null;
    /** The listing's own page, for jobs from a website. */
    url: string | null;
  };
}

function hostOf(url: string): string {
  return new URL(url).hostname;
}

function toJobDto(job: JobWithMessage): JobDto {
  const { message } = job;
  const post: JobDto['post'] = message
    ? {
        messageId: message.id,
        source: message.chat.role,
        chatName: message.chat.name,
        platform: isTelegramJid(message.chat.jid) ? 'telegram' : 'whatsapp',
        type: message.type,
        text: message.text,
        ocrText: message.ocrText,
        links: extractLinks(combinedText(message.text, message.ocrText)),
        emails: extractEmails(combinedText(message.text, message.ocrText)),
        isForwarded: message.isForwarded,
        sentAt: message.sentAt.toISOString(),
        deletedAt: message.deletedAt?.toISOString() ?? null,
        mediaUrl: message.mediaStatus === 'downloaded' ? `/api/messages/${message.id}/media` : null,
        url: null,
      }
    : {
        messageId: null,
        source: 'website',
        chatName: job.source?.name ?? (job.url ? hostOf(job.url) : null),
        platform: job.createdBy === 'gateway' ? 'email' : 'web',
        type: 'text',
        text: job.text,
        ocrText: null,
        links: [...new Set([...(job.url ? [job.url] : []), ...extractLinks(job.text)])],
        emails: extractEmails(job.text),
        isForwarded: false,
        sentAt: (job.postedAt ?? job.createdAt).toISOString(),
        deletedAt: null,
        mediaUrl: null,
        url: job.url,
      };
  return {
    id: job.id,
    status: job.status,
    note: job.note,
    extracted: job.extracted,
    duplicateOfId: job.duplicateOfId,
    createdBy: job.createdBy,
    sourceId: job.sourceId,
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
    statusChangedAt: job.statusChangedAt?.toISOString() ?? null,
    post,
  };
}

/** Read and update side of the jobs list, used by the API. */
export class JobQueryService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly events?: GatewayEvents,
  ) {}

  /**
   * Records a job an agent (or the owner) found on a website. Safe to repeat: the same listing url
   * returns the stored job with created false. A repost of a job already listed, from a chat or a
   * website, is stored as "duplicate" pointing at the original, whatever status was sent.
   */
  async create(body: CreateJobBody, caller: Caller | 'gateway'): Promise<{ job: JobDto; created: boolean }> {
    const existing = await findJobByUrl(this.prisma, body.url);
    if (existing) return { job: toJobDto(existing), created: false };
    if (body.sourceId && !(await this.prisma.source.findUnique({ where: { id: body.sourceId }, select: { id: true } }))) {
      throw notFound('Source');
    }

    const text = combinedText(body.url, body.description);
    const dedupeKey = fingerprint(text);
    const original = await findOriginalJob(this.prisma, text, dedupeKey);
    const status = original ? 'duplicate' : body.status;
    const extracted = {
      ...body.extracted,
      role: body.title,
      ...(body.company ? { company: body.company } : {}),
      ...(body.location ? { location: body.location } : {}),
    };
    try {
      const job = await createJob(this.prisma, {
        url: body.url,
        text: body.description,
        postedAt: body.postedAt ?? null,
        sourceId: body.sourceId ?? null,
        createdBy: caller,
        status,
        duplicateOfId: original?.id ?? null,
        // A job reported as already acted on counts as decided, so it shows in the decisions list.
        statusChangedAt: status !== 'new' && status !== 'duplicate' ? new Date() : null,
        note: body.note ?? null,
        extracted,
        dedupeKey,
      });
      if (!original) {
        this.events?.emit('job.created', {
          jobId: job.id,
          messageId: null,
          sourceId: job.sourceId,
          source: 'website',
          sentAt: (job.postedAt ?? job.createdAt).toISOString(),
        });
      }
      return { job: toJobDto(job), created: true };
    } catch (error) {
      // Two reports of the same listing at the same moment: the other one won.
      if (!isUniqueViolation(error)) throw error;
      const winner = await findJobByUrl(this.prisma, body.url);
      if (!winner) throw error;
      return { job: toJobDto(winner), created: false };
    }
  }

  async list(query: ListJobsQuery): Promise<{ items: JobDto[]; nextCursor: string | null }> {
    const cursor = query.cursor ? decodeCursor(query.cursor) : undefined;
    const rows = await findJobsPage(this.prisma, query, cursor, query.limit);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: page.map(toJobDto),
      nextCursor:
        rows.length > query.limit && last
          ? encodeCursor({ at: (query.sort === 'decided' ? last.statusChangedAt : null) ?? last.createdAt, id: last.id })
          : null,
    };
  }

  /** Counts per status for the dashboard; statuses with no jobs report 0. */
  async summary(): Promise<Record<'new' | 'shortlisted' | 'skipped' | 'applied' | 'duplicate', number>> {
    const counts = await countJobsByStatus(this.prisma);
    return {
      new: counts.new ?? 0,
      shortlisted: counts.shortlisted ?? 0,
      skipped: counts.skipped ?? 0,
      applied: counts.applied ?? 0,
      duplicate: counts.duplicate ?? 0,
    };
  }

  /** Jobs by id in the given order (used to return search hits); unknown ids are left out. */
  async byIds(ids: string[]): Promise<JobDto[]> {
    if (ids.length === 0) return [];
    const rows = await this.prisma.jobPost.findMany({ where: { id: { in: ids } }, include: jobInclude });
    const byId = new Map(rows.map((row) => [row.id, row]));
    return ids.flatMap((id) => {
      const row = byId.get(id);
      return row ? [toJobDto(row)] : [];
    });
  }

  async get(id: string): Promise<JobDto> {
    const job = await findJobById(this.prisma, id);
    if (!job) throw notFound('Job');
    return toJobDto(job);
  }

  async update(id: string, body: UpdateJobBody): Promise<JobDto> {
    const existing = await findJobById(this.prisma, id);
    if (!existing) throw notFound('Job');
    const statusChanged = body.status !== undefined && body.status !== existing.status;
    const job = await updateJob(this.prisma, id, {
      ...(body.status !== undefined ? { status: body.status } : {}),
      ...(statusChanged ? { statusChangedAt: new Date() } : {}),
      ...(body.note !== undefined ? { note: body.note } : {}),
      ...(body.extracted !== undefined ? { extracted: body.extracted ?? Prisma.DbNull } : {}),
    });
    return toJobDto(job);
  }
}
