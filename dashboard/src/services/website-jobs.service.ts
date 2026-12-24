import { z } from 'zod';
import { Prisma } from '@/generated/prisma/client';
import { ApiError } from '@/lib/api-error';
import { decodeCursor, pageOf } from '@/lib/cursor';
import { isUniqueViolation, type DbClient } from '@/lib/db';
import type { CreateWebsiteJob, ListWebsiteJobs } from '@/schemas/website-store.schema';
import { extractEmails, extractLinks } from '@/shared/extract';
import { DRAFT_CLOSING_STATUSES } from '@/shared/draft-rules';
import { combinedText, fingerprint, REPOST_WINDOW_DAYS, repeatOf } from '@/shared/job-text';
import { resolveSendPolicy, type SendPolicyTable } from '@/shared/send-policy';
import { SYNC_STEPS, syncStepSchema, type SyncStep } from '@/shared/sync.schema';
import { ANSWERABLE_STATUSES, BEFORE_APPLYING, captureFieldSchema, captureStageSchema, jobStatusSchema, OUTREACH_STATUSES, type JobStatus, type SetOutcomeBody, type UpdateJobBody } from '@/shared/website.schema';
import { storedWritingChecksSchema } from '@/shared/writing-checks';
import { sendPolicies } from './website-instructions.service';
import type { Caller } from './website-sources.service';

/** Keeps one account from filling the free database: years of sweeps at a few jobs a day. */
export const MAX_JOBS = 5000;
/**
 * A page of jobs ends early past this many bytes, with a cursor for the rest: 200 long jobs would pass Vercel's 4.5 MB
 * response limit, and list_jobs sends the page again as indented text inside its JSON answer.
 */
export const JOB_PAGE_BYTES = 2_000_000;
/** Recent jobs a new one is compared with, to spot a repost. */
const REPOST_COMPARE = 50;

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
    outcome: job.outcome,
    outcomeAt: job.outcomeAt?.toISOString() ?? null,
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

type JobSteps = Pick<WebsiteJobRow, 'history' | 'status' | 'statusChangedAt' | 'createdAt' | 'createdBy'>;
const storedStepsSchema = z.array(syncStepSchema).catch([]);
const step = (type: SyncStep['type'], from: string | null, to: string | null, by: SyncStep['by'], at: Date, backfilled = false): SyncStep => ({ type, from, to, by, at: at.toISOString(), backfilled, fromEmail: false });

/** A job's steps, oldest first. For one from before steps were kept, what its dates still say. */
export function stepsOf(job: JobSteps): SyncStep[] {
  const kept = job.history === null ? [] : storedStepsSchema.parse(job.history);
  if (kept.length > 0) return kept;
  const found = step('found', null, job.status === 'duplicate' ? 'duplicate' : 'new', job.createdBy === 'owner' ? 'owner' : 'agent', job.createdAt);
  return job.statusChangedAt && job.status !== 'new' ? [found, step('status', null, job.status, null, job.statusChangedAt, true)] : [found];
}

/** GET /api/v1/jobs/:id/history, in the gateway's shape. Whose email an answer came from is never here. */
export async function jobHistory(db: DbClient, userId: string, id: string) {
  return { items: stepsOf(await findJob(db, userId, id)).map((item) => ({ ...item, email: null })) };
}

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
  const decided = status !== 'new' && status !== 'duplicate';
  const now = new Date();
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
        statusChangedAt: decided ? now : null,
        createdAt: now,
        history: [step('found', null, originalId ? 'duplicate' : 'new', caller, now), ...(decided ? [step('status', 'new', status, caller, now)] : [])],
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

/** Jobs whose draft is still open: the same rule as isDraftClosed, for a query. */
export function draftOpenWhere(db: DbClient): Prisma.WebsiteJobWhereInput {
  return {
    OR: [
      { status: { notIn: DRAFT_CLOSING_STATUSES } },
      { statusChangedAt: null },
      { draftUpdatedAt: null },
      { draftUpdatedAt: { gt: db.websiteJob.fields.statusChangedAt } },
    ],
  };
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
          // A sent draft is a record; one waiting for anything closes once the owner applied without it.
          ...(query.draft && query.draft !== 'sent' ? [draftOpenWhere(db)] : []),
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
  const items = rows.slice(0, query.limit).map((row) => toDto(row, policies));
  let fit = 0;
  for (let bytes = 0; fit < items.length; fit += 1) {
    bytes += Buffer.byteLength(JSON.stringify(items[fit]));
    if (fit > 0 && bytes > JOB_PAGE_BYTES) break;
  }
  const { nextCursor } = pageOf(rows, fit, (row) => row[by] ?? row.createdAt);
  return { items: items.slice(0, fit), nextCursor };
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
    db.websiteJob.count({ where: { ...where, draftStatus: 'pending', AND: [draftOpenWhere(db)] } }),
    db.websiteJob.count({ where: { ...where, draftStatus: 'approved', AND: [draftOpenWhere(db)] } }),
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

const CHANGE_TRIES = 3;

/**
 * Writes a new status or answer with its step. It applies only to the state that was read (and that `check` allowed):
 * when another change lands in between, it reads again.
 */
async function changeState(
  db: DbClient,
  userId: string,
  id: string,
  { status, outcome, at, by, redate = false }: { status?: string | undefined; outcome?: string | null | undefined; at: Date; by: Caller; redate?: boolean },
  data: Prisma.WebsiteJobUncheckedUpdateManyInput,
  check: (job: WebsiteJobRow) => void,
): Promise<WebsiteJobDto> {
  for (let attempt = 1; ; attempt += 1) {
    const job = await findJob(db, userId, id);
    check(job);
    const steps = stepsOf(job);
    const before = steps.length;
    const change: Prisma.WebsiteJobUncheckedUpdateManyInput = { ...data };
    if (status !== undefined && status !== job.status) {
      steps.push(step('status', job.status, status, by, at));
      change.status = status;
      change.statusChangedAt = at;
    }
    // The application was never made after all, so its answer goes too.
    const answer = status !== undefined && BEFORE_APPLYING.includes(status) ? null : outcome;
    if (answer !== undefined && answer !== job.outcome) {
      steps.push(step('outcome', job.outcome, answer, by, at));
      change.outcome = answer;
      change.outcomeAt = answer === null ? null : at;
    } else if (redate && answer && job.outcomeAt) {
      // A correction, not a new step: the step already there takes the right date.
      const last = steps.findLast((item) => item.type === 'outcome' && item.to === answer);
      if (last) last.at = at.toISOString();
      change.outcomeAt = at;
      change.history = steps;
    }
    if (steps.length > before) change.history = steps.slice(-SYNC_STEPS);
    const { count } = await db.websiteJob.updateMany({ where: { id, userId, status: job.status, outcome: job.outcome }, data: change });
    if (count > 0) return getJob(db, userId, id);
    if (attempt === CHANGE_TRIES) throw new ApiError(409, 'CONFLICT', 'This job changed at the same moment. Try again.');
  }
}

export async function updateJob(db: DbClient, userId: string, id: string, body: UpdateJobBody, by: Caller): Promise<WebsiteJobDto> {
  const { status, note, extracted, kind, contact, ifStatus } = body;
  return changeState(db, userId, id, { status, at: new Date(), by }, { note, extracted: extracted === null ? Prisma.DbNull : extracted, kind, contact }, (job) => {
    // changeState writes only to the status it read here, so of two agents claiming one job, one gets this 409.
    if (ifStatus !== undefined && job.status !== ifStatus) {
      throw new ApiError(409, 'CONFLICT', `This job is "${job.status}" now, not "${ifStatus}": someone else changed it. Read it again with get_job and leave it unless it is still yours to work on.`);
    }
    checkStatusFitsKind(status ?? job.status, kind ?? job.kind);
  });
}

/** How an application or outreach went; null takes it back. The same answer again changes nothing, or its date when `at` is given. */
export async function setOutcome(db: DbClient, userId: string, id: string, { outcome, at }: SetOutcomeBody, by: Caller): Promise<WebsiteJobDto> {
  return changeState(db, userId, id, { outcome, at: at ?? new Date(), by, redate: at !== undefined }, {}, (job) => {
    if (outcome === null) return;
    if (outcome === 'replied' && job.kind === 'opportunity') {
      throw new ApiError(400, 'VALIDATION_ERROR', 'For an opportunity, record a reply as its status: set status "replied" instead.');
    }
    if (!ANSWERABLE_STATUSES.includes(job.status)) {
      throw new ApiError(409, 'CONFLICT', `This one is still "${job.status}". Mark it applied (or contacted, for an opportunity) before recording how it went.`);
    }
  });
}
