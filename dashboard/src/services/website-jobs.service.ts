import { z } from 'zod';
import { Prisma } from '@/generated/prisma/client';
import { ApiError } from '@/lib/api-error';
import { decodeCursor, pageOf } from '@/lib/cursor';
import { isUniqueViolation, type DbClient } from '@/lib/db';
import type { CreateWebsiteJob, ListWebsiteJobs } from '@/schemas/website-store.schema';
import { extractEmails, extractLinks } from '@/shared/extract';
import { combinedText, fingerprint, REPOST_WINDOW_DAYS, repeatOf } from '@/shared/job-text';
import { resolveSendPolicy, type SendPolicyTable } from '@/shared/send-policy';
import { captureFieldSchema, captureStageSchema, jobStatusSchema, OUTREACH_STATUSES, type JobStatus, type UpdateJobBody } from '@/shared/website.schema';
import { storedWritingChecksSchema } from '@/shared/writing-checks';
import { sendPolicies } from './website-instructions.service';
import type { Caller } from './website-sources.service';

/** Keeps one account from filling the free database: years of sweeps at a few jobs a day. */
export const MAX_JOBS = 5000;
/** Recent jobs a new one is compared with, to spot a repost. */
const REPOST_COMPARE = 300;

const include = {
  source: { select: { name: true, sendPolicy: true } },
  captures: { orderBy: { stage: 'desc' } },
} satisfies Prisma.WebsiteJobInclude;
export type WebsiteJobRow = Prisma.WebsiteJobGetPayload<{ include: typeof include }>;

const storedFieldsSchema = z.array(captureFieldSchema).catch([]);

function toDraftDto(job: WebsiteJobRow) {
  if (!job.draftStatus) return null;
  return {
    channel: job.draftChannel,
    to: job.draftTo,
    subject: job.draftSubject,
    text: job.draftText,
    status: job.draftStatus,
    note: job.draftNote,
    version: job.draftVersion,
    updatedAt: job.draftUpdatedAt?.toISOString() ?? null,
    approvedAt: job.draftApprovedAt?.toISOString() ?? null,
    sentAt: job.draftSentAt?.toISOString() ?? null,
    checks: storedWritingChecksSchema.catch([]).parse(job.draftChecks),
    captures: job.captures.map((capture) => ({
      id: capture.id,
      stage: captureStageSchema.parse(capture.stage),
      pageUrl: capture.pageUrl,
      fields: storedFieldsSchema.parse(capture.fields),
      // Read through /api/captures/<id>/screenshot, owner only.
      hasScreenshot: capture.screenshotPath !== null,
      draftVersion: capture.draftVersion,
      updatedAt: capture.updatedAt.toISOString(),
    })),
  };
}

/** The gateway's JobDto for a job from a website, field for field. */
function toDto(job: WebsiteJobRow, policies: SendPolicyTable) {
  return {
    id: job.id,
    status: job.status,
    note: job.note,
    extracted: job.extracted,
    duplicateOfId: job.duplicateOfId,
    createdBy: job.createdBy,
    kind: job.kind,
    contact: job.contact,
    sourceId: job.sourceId,
    effectiveSendPolicy: resolveSendPolicy(policies, 'web', job.source?.sendPolicy),
    draft: toDraftDto(job),
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
    statusChangedAt: job.statusChangedAt?.toISOString() ?? null,
    post: {
      messageId: null,
      originMessageId: null,
      chatId: null,
      source: 'website',
      chatName: job.source?.name ?? new URL(job.url).hostname,
      platform: 'web',
      type: 'text',
      text: job.text,
      ocrText: null,
      links: [...new Set([job.url, ...extractLinks(job.text)])],
      emails: extractEmails(job.text),
      isForwarded: false,
      sentAt: (job.postedAt ?? job.createdAt).toISOString(),
      deletedAt: null,
      mediaUrl: null,
      url: job.url,
      inboxId: null,
    },
  };
}
export type WebsiteJobDto = ReturnType<typeof toDto>;

const jobNotFound = () => new ApiError(404, 'NOT_FOUND', 'Job not found.');

/** The account's job; another account's answers the same as a missing one. */
export async function findJob(db: DbClient, userId: string, id: string): Promise<WebsiteJobRow> {
  const job = await db.websiteJob.findFirst({ where: { id, userId }, include });
  if (!job) throw jobNotFound();
  return job;
}

export async function getJob(db: DbClient, userId: string, id: string): Promise<WebsiteJobDto> {
  const [job, policies] = await Promise.all([findJob(db, userId, id), sendPolicies(db, userId)]);
  return toDto(job, policies);
}

/** contacted and replied describe reaching out to a lead, so only opportunities may have them. */
function checkStatusFitsKind(status: string, kind: string): void {
  if ((OUTREACH_STATUSES as readonly string[]).includes(status) && kind !== 'opportunity') {
    throw new ApiError(400, 'VALIDATION_ERROR', `Status "${status}" is for opportunities. Set kind to "opportunity" first, or use applied for a job.`);
  }
}

/** The job this listing repeats, if any. Only website jobs are here to compare with; chats and emails stay on the gateway. */
async function findOriginal(db: DbClient, userId: string, text: string, dedupeKey: string): Promise<string | null> {
  const where = { userId, status: { not: 'duplicate' } };
  const exact = await db.websiteJob.findFirst({ where: { ...where, dedupeKey }, orderBy: { createdAt: 'asc' }, select: { id: true } });
  if (exact) return exact.id;
  const recent = await db.websiteJob.findMany({
    where: { ...where, createdAt: { gte: new Date(Date.now() - REPOST_WINDOW_DAYS * 86_400_000) } },
    orderBy: { createdAt: 'desc' },
    take: REPOST_COMPARE,
    select: { id: true, url: true, text: true },
  });
  const repeats = repeatOf(text);
  return recent.findLast((job) => repeats(combinedText(job.url, job.text)))?.id ?? null;
}

/** Safe to repeat: the same address returns the stored job, with created false. A repost is stored as a duplicate. */
export async function createJob(db: DbClient, userId: string, body: CreateWebsiteJob, caller: Caller): Promise<{ job: WebsiteJobDto; created: boolean }> {
  const kind = body.kind ?? 'job';
  checkStatusFitsKind(body.status, kind);
  const stored = async () => {
    const row = await db.websiteJob.findUnique({ where: { userId_url: { userId, url: body.url } }, include });
    return row && { job: toDto(row, await sendPolicies(db, userId)), created: false };
  };
  const existing = await stored();
  if (existing) return existing;
  if (body.sourceId && !(await db.websiteSource.findFirst({ where: { id: body.sourceId, userId }, select: { id: true } }))) {
    throw new ApiError(404, 'NOT_FOUND', 'Source not found.');
  }
  if ((await db.websiteJob.count({ where: { userId } })) >= MAX_JOBS) {
    throw new ApiError(409, 'TOO_MANY_JOBS', `An account keeps at most ${String(MAX_JOBS)} website jobs.`);
  }

  const text = combinedText(body.url, body.description);
  const dedupeKey = fingerprint(text);
  const originalId = await findOriginal(db, userId, text, dedupeKey);
  const status = originalId ? 'duplicate' : body.status;
  try {
    const row = await db.websiteJob.create({
      data: {
        userId,
        sourceId: body.sourceId,
        createdBy: caller,
        kind,
        contact: body.contact,
        url: body.url,
        text: body.description,
        postedAt: body.postedAt,
        status,
        dedupeKey,
        duplicateOfId: originalId,
        // A job reported as already acted on counts as decided.
        statusChangedAt: status !== 'new' && status !== 'duplicate' ? new Date() : null,
        note: body.note,
        extracted: {
          ...body.extracted,
          role: body.title,
          ...(body.company ? { company: body.company } : {}),
          ...(body.location ? { location: body.location } : {}),
        },
      },
      include,
    });
    return { job: toDto(row, await sendPolicies(db, userId)), created: true };
  } catch (error) {
    // Two reports of the same listing at the same moment: the other one won.
    const winner = isUniqueViolation(error) ? await stored() : null;
    if (!winner) throw error;
    return winner;
  }
}

/** approvedAfter: of the approved drafts asked for, only those approved since. */
export async function listJobs(db: DbClient, userId: string, query: ListWebsiteJobs, approvedAfter?: Date): Promise<{ items: WebsiteJobDto[]; nextCursor: string | null }> {
  if (query.platform && !query.platform.includes('web')) return { items: [], nextCursor: null };
  const cursor = query.cursor ? decodeCursor(query.cursor) : null;
  const by = query.sort === 'decided' ? 'statusChangedAt' : 'createdAt';
  const [rows, policies] = await Promise.all([
    db.websiteJob.findMany({
      where: {
        userId,
        status: query.status ?? { not: 'duplicate' },
        sourceId: query.sourceId,
        kind: query.kind,
        draftStatus: query.draft,
        ...(query.draft === 'approved' && approvedAfter ? { draftApprovedAt: { gt: approvedAfter } } : {}),
        AND: [
          ...(by === 'statusChangedAt' ? [{ statusChangedAt: { not: null } }] : []),
          ...(cursor ? [{ OR: [{ [by]: { lt: cursor.at } }, { [by]: cursor.at, id: { lt: cursor.id } }] }] : []),
        ],
      },
      orderBy: [{ [by]: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      include,
    }),
    sendPolicies(db, userId),
  ]);
  const { page, nextCursor } = pageOf(rows, query.limit, (row) => row[by] ?? row.createdAt);
  return { items: page.map((row) => toDto(row, policies)), nextCursor };
}

/** Counts per status and drafts waiting, for one kind or all; with `since`, also what changed after it. */
export async function jobSummary(db: DbClient, userId: string, kind?: 'job' | 'opportunity', since?: Date) {
  const where = { userId, kind };
  const countBy = async (extra: Prisma.WebsiteJobWhereInput) => {
    const rows = await db.websiteJob.groupBy({ by: ['status'], where: { ...where, ...extra }, _count: { _all: true } });
    return new Map(rows.map((row) => [row.status, row._count._all]));
  };
  const [all, pending, approved, created, decided] = await Promise.all([
    countBy({}),
    db.websiteJob.count({ where: { ...where, draftStatus: 'pending' } }),
    db.websiteJob.count({ where: { ...where, draftStatus: 'approved' } }),
    since ? db.websiteJob.count({ where: { ...where, status: { not: 'duplicate' }, createdAt: { gt: since } } }) : 0,
    since ? countBy({ statusChangedAt: { gt: since } }) : new Map<string, number>(),
  ]);
  const of = (counts: Map<string, number>, status: JobStatus) => counts.get(status) ?? 0;
  const decidedSince = { shortlisted: of(decided, 'shortlisted'), applied: of(decided, 'applied'), skipped: of(decided, 'skipped') };
  return {
    ...(Object.fromEntries(jobStatusSchema.options.map((status) => [status, of(all, status)])) as Record<JobStatus, number>),
    drafts: { pending, approved },
    ...(since ? { since: { at: since.toISOString(), created, decided: decidedSince } } : {}),
  };
}

export async function updateJob(db: DbClient, userId: string, id: string, body: UpdateJobBody): Promise<WebsiteJobDto> {
  const existing = await findJob(db, userId, id);
  checkStatusFitsKind(body.status ?? existing.status, body.kind ?? existing.kind);
  const statusChanged = body.status !== undefined && body.status !== existing.status;
  const { count } = await db.websiteJob.updateMany({
    where: { id, userId },
    data: {
      status: body.status,
      statusChangedAt: statusChanged ? new Date() : undefined,
      note: body.note,
      extracted: body.extracted === null ? Prisma.DbNull : body.extracted,
      kind: body.kind,
      contact: body.contact,
    },
  });
  if (count === 0) throw jobNotFound();
  return getJob(db, userId, id);
}
