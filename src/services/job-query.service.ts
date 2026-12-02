import { Prisma } from '../generated/prisma/client.js';
import { decodeCursor, encodeCursor } from '../lib/cursor.js';
import { notFound } from '../lib/errors.js';
import { extractEmails, extractLinks } from '../lib/extract.js';
import type { PrismaClient } from '../lib/prisma.js';
import { findJobById, findJobsPage, updateJob, type JobWithMessage } from '../models/job.model.js';
import type { ListJobsQuery, UpdateJobBody } from '../schemas/api.schema.js';
import { combinedText } from './job.service.js';

export interface JobDto {
  id: string;
  status: string;
  note: string | null;
  extracted: unknown;
  duplicateOfId: string | null;
  createdAt: string;
  updatedAt: string;
  statusChangedAt: string | null;
  post: {
    messageId: string;
    source: string | null;
    type: string;
    text: string | null;
    ocrText: string | null;
    links: string[];
    emails: string[];
    isForwarded: boolean;
    sentAt: string;
    deletedAt: string | null;
    mediaUrl: string | null;
  };
}

function toJobDto(job: JobWithMessage): JobDto {
  const { message } = job;
  const text = combinedText(message.text, message.ocrText);
  return {
    id: job.id,
    status: job.status,
    note: job.note,
    extracted: job.extracted,
    duplicateOfId: job.duplicateOfId,
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
    statusChangedAt: job.statusChangedAt?.toISOString() ?? null,
    post: {
      messageId: message.id,
      source: message.chat.role,
      type: message.type,
      text: message.text,
      ocrText: message.ocrText,
      links: extractLinks(text),
      emails: extractEmails(text),
      isForwarded: message.isForwarded,
      sentAt: message.sentAt.toISOString(),
      deletedAt: message.deletedAt?.toISOString() ?? null,
      mediaUrl: message.mediaStatus === 'downloaded' ? `/api/messages/${message.id}/media` : null,
    },
  };
}

/** Read and update side of the jobs list, used by the API. */
export class JobQueryService {
  constructor(private readonly prisma: PrismaClient) {}

  async list(query: ListJobsQuery): Promise<{ items: JobDto[]; nextCursor: string | null }> {
    const cursor = query.cursor ? decodeCursor(query.cursor) : undefined;
    const rows = await findJobsPage(this.prisma, query, cursor, query.limit);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: page.map(toJobDto),
      nextCursor: rows.length > query.limit && last ? encodeCursor({ at: last.createdAt, id: last.id }) : null,
    };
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
