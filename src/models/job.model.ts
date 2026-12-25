import type { Prisma } from '../generated/prisma/client.js';
import { DRAFT_CLOSING_STATUSES } from '../lib/draft-rules.js';
import { AppError } from '../lib/errors.js';
import { chatPlatformWhere } from '../lib/platform.js';
import { BEFORE_APPLYING } from '../schemas/website.schema.js';
import { isRecordMissing, type PrismaClient } from '../lib/prisma.js';
import type { SyncStep } from '../schemas/sync.schema.js';
import type { JobEventBy, JobEventOrigin, NewJobEvent } from './job-event.model.js';

const chatSelect = { id: true, role: true, name: true, jid: true, sendPolicy: true } satisfies Prisma.ChatSelect;

export const jobInclude = {
  message: {
    select: {
      id: true,
      type: true,
      text: true,
      ocrText: true,
      isForwarded: true,
      sentAt: true,
      deletedAt: true,
      mediaStatus: true,
      chat: { select: chatSelect },
    },
  },
  // A lead recorded from one line of a digest: the digest message and its chat.
  originMessage: { select: { id: true, chat: { select: chatSelect } } },
  source: { select: { id: true, name: true, url: true, sendPolicy: true } },
  emailAccount: { select: { sendPolicy: true } },
  // What the agent entered in a website application form for the current draft (one per stage).
  captures: {
    select: { id: true, stage: true, draftVersion: true, pageUrl: true, fields: true, fileName: true, createdAt: true, updatedAt: true },
    orderBy: { stage: 'desc' },
  },
} satisfies Prisma.JobPostInclude;

export type JobWithMessage = Prisma.JobPostGetPayload<{ include: typeof jobInclude }>;

/** Where a job came from (JobPost.origin). "unknown" counts as private: only "website" may leave this computer. */
export type JobOrigin = 'chat' | 'email' | 'website' | 'unknown';

export type JobSourceFilter = 'job_source' | 'self' | 'website';
export type JobPlatformFilter = 'whatsapp' | 'telegram' | 'web' | 'email';

export interface JobFilters {
  status?: string;
  source?: JobSourceFilter;
  platform?: JobPlatformFilter[];
  /** One website's jobs. */
  sourceId?: string;
  kind?: 'job' | 'opportunity';
  /** Jobs whose draft is in this state. */
  draft?: string;
  sort?: 'created' | 'decided';
}

/** A job posted in, or picked out of a message in, a watched chat matching this filter. */
function inWatchedChat(chat: Prisma.ChatWhereInput): Prisma.JobPostWhereInput {
  const watched = { monitored: true, ...chat };
  return { OR: [{ message: { chat: watched } }, { messageId: null, originMessage: { chat: watched } }] };
}

/**
 * Which jobs are visible: chat jobs (and leads picked out of chat messages) only while their chat is
 * monitored, like its messages, and every job reported from a website or an alert email. Relation
 * filters fail silently, so this lives in one place.
 */
function onePlatform(platform: JobPlatformFilter, source?: JobSourceFilter): Prisma.JobPostWhereInput {
  // Jobs without a message come from websites (reported by an agent or the owner) or from alert emails (the gateway).
  if (platform === 'email') return { messageId: null, originMessageId: null, createdBy: 'gateway' };
  if (platform === 'web') return { messageId: null, originMessageId: null, NOT: { createdBy: 'gateway' } };
  return inWatchedChat({ ...(source ? { role: source } : {}), ...chatPlatformWhere(platform) });
}

function visibleJobs(source?: JobSourceFilter, sourceId?: string, platforms?: JobPlatformFilter[]): Prisma.JobPostWhereInput {
  if (sourceId) return { messageId: null, sourceId };
  if (source === 'website') return { messageId: null, originMessageId: null };
  if (platforms && platforms.length > 0) return { OR: platforms.map((platform) => onePlatform(platform, source)) };
  if (source) return inWatchedChat({ role: source });
  return { OR: [{ messageId: null, originMessageId: null }, inWatchedChat({})] };
}

/** Job counts per status, visible jobs only, for one kind or all. */
export async function countJobsByStatus(prisma: PrismaClient, kind?: 'job' | 'opportunity'): Promise<Record<string, number>> {
  const rows = await prisma.jobPost.groupBy({
    by: ['status'],
    where: { AND: [visibleJobs()], ...(kind ? { kind } : {}) },
    _count: { _all: true },
  });
  return Object.fromEntries(rows.map((row) => [row.status, row._count._all]));
}

/**
 * What changed after `since`, visible jobs only: jobs found (duplicates left out), and jobs decided after it,
 * counted by the status they have now.
 */
export async function countJobsSince(
  prisma: PrismaClient,
  since: Date,
  kind?: 'job' | 'opportunity',
): Promise<{ created: number; decided: Record<string, number> }> {
  const [created, decided] = await Promise.all([
    prisma.jobPost.count({ where: { AND: [visibleJobs()], status: { not: 'duplicate' }, createdAt: { gt: since }, ...(kind ? { kind } : {}) } }),
    prisma.jobPost.groupBy({
      by: ['status'],
      where: { AND: [visibleJobs()], statusChangedAt: { gt: since }, ...(kind ? { kind } : {}) },
      _count: { _all: true },
    }),
  ]);
  return { created, decided: Object.fromEntries(decided.map((row) => [row.status, row._count._all])) };
}

/** Jobs whose draft is still open: the same rule as isDraftClosed, for a query. */
export function draftOpenWhere(prisma: PrismaClient): Prisma.JobPostWhereInput {
  return {
    OR: [
      { status: { notIn: DRAFT_CLOSING_STATUSES } },
      { statusChangedAt: null },
      { draftUpdatedAt: null },
      { draftUpdatedAt: { gt: prisma.jobPost.fields.statusChangedAt } },
    ],
  };
}

/** Visible jobs with an open draft in this state (drafts waiting for the owner, approved ones waiting to be sent). */
export function countJobsWithDraft(prisma: PrismaClient, draftStatus: string, kind?: 'job' | 'opportunity'): Promise<number> {
  return prisma.jobPost.count({ where: { AND: [visibleJobs(), draftOpenWhere(prisma)], draftStatus, ...(kind ? { kind } : {}) } });
}

/** Newest first. One extra row is returned so the caller can tell whether more exist. */
export function findJobsPage(
  prisma: PrismaClient,
  filters: JobFilters,
  cursor: { at: Date; id: string } | undefined,
  limit: number,
): Promise<JobWithMessage[]> {
  const decided = filters.sort === 'decided';
  return prisma.jobPost.findMany({
    where: {
      // A sent draft is a record; one waiting for anything closes once the owner applied without it.
      AND: [visibleJobs(filters.source, filters.sourceId, filters.platform), ...(filters.draft && filters.draft !== 'sent' ? [draftOpenWhere(prisma)] : [])],
      status: filters.status ?? { not: 'duplicate' },
      ...(filters.kind ? { kind: filters.kind } : {}),
      ...(filters.draft ? { draftStatus: filters.draft } : {}),
      ...(decided ? { statusChangedAt: { not: null } } : {}),
      ...(cursor
        ? decided
          ? { OR: [{ statusChangedAt: { lt: cursor.at } }, { statusChangedAt: cursor.at, id: { lt: cursor.id } }] }
          : { OR: [{ createdAt: { lt: cursor.at } }, { createdAt: cursor.at, id: { lt: cursor.id } }] }
        : {}),
    },
    orderBy: decided ? [{ statusChangedAt: 'desc' }, { id: 'desc' }] : [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    include: jobInclude,
  });
}

/** The most applications looked for in the owner's email at once, newest first. */
const MAX_AWAITING = 500;

/**
 * Applications and outreach that went out since then and have no final answer yet: visible jobs only, so a chat the
 * owner stopped watching stops here too.
 */
export function findJobsAwaitingReply(prisma: PrismaClient, since: Date): Promise<JobWithMessage[]> {
  return prisma.jobPost.findMany({
    where: {
      AND: [visibleJobs(), { OR: [{ outcome: null }, { outcome: { notIn: ['offer', 'not_selected'] } }] }],
      status: { in: ['applied', 'contacted', 'replied'] },
      statusChangedAt: { gte: since },
    },
    orderBy: [{ statusChangedAt: 'desc' }, { id: 'desc' }],
    take: MAX_AWAITING,
    include: jobInclude,
  });
}

export function findJobById(prisma: PrismaClient, id: string): Promise<JobWithMessage | null> {
  return prisma.jobPost.findUnique({ where: { id }, include: jobInclude });
}

export function findJobByMessageId(prisma: PrismaClient, messageId: string): Promise<JobWithMessage | null> {
  return prisma.jobPost.findUnique({ where: { messageId }, include: jobInclude });
}

export function findJobByUrl(prisma: PrismaClient, url: string): Promise<JobWithMessage | null> {
  return prisma.jobPost.findUnique({ where: { url }, include: jobInclude });
}

/**
 * Adds a job with the start of its history: found, then the status it came with when someone had already acted on
 * it. chatId is the chat it was posted in or picked out of. backfilled: it was decided somewhere that kept no history.
 * steps: the history it already has, from the owner's website account.
 */
export function createJob(
  prisma: PrismaClient,
  data: Omit<Prisma.JobPostUncheckedCreateInput, 'history'> & { origin: JobOrigin },
  { chatId = null, backfilled = false, steps }: { chatId?: string | null; backfilled?: boolean; steps?: SyncStep[] | undefined } = {},
): Promise<JobWithMessage> {
  const createdAt = data.createdAt ?? new Date();
  const status = data.status ?? 'new';
  const by = data.createdBy ?? 'gateway';
  const from: JobEventOrigin = {
    kind: data.kind ?? 'job',
    origin: data.origin,
    chatId,
    sourceId: data.sourceId ?? null,
    emailAccountId: data.emailAccountId ?? null,
  };
  const history: NewJobEvent[] = [{ ...from, type: 'found', to: status === 'duplicate' ? 'duplicate' : 'new', by, at: createdAt }];
  if (status !== 'new' && status !== 'duplicate') {
    history.push({ ...from, type: 'status', from: 'new', to: status, by: backfilled ? null : by, at: data.statusChangedAt ?? createdAt, backfilled });
  }
  const kept: NewJobEvent[] | undefined = steps?.map(({ type, from: before, to, by: who, at, backfilled: old }) => ({ ...from, type, from: before, to, by: who, at: new Date(at), backfilled: old }));
  return prisma.jobPost.create({ data: { ...data, createdAt, history: { create: kept?.length ? kept : history } }, include: jobInclude });
}

/** Changes anything but the status and outcome, which go through changeJob so their history is kept. */
export function updateJob(
  prisma: PrismaClient,
  id: string,
  data: Omit<Prisma.JobPostUpdateInput, 'origin' | 'status' | 'statusChangedAt' | 'outcome' | 'outcomeAt' | 'history'>,
): Promise<JobWithMessage> {
  return prisma.jobPost.update({ where: { id }, data, include: jobInclude });
}

/** A new status or outcome for a job. Leave out the one that stays. */
export interface JobStep {
  status?: string | undefined;
  /** null takes the outcome back. */
  outcome?: string | null | undefined;
  at: Date;
  by: JobEventBy;
  backfilled?: boolean;
  /** at was given on purpose: the same outcome again corrects its date instead of changing nothing. */
  redate?: boolean;
  /** The employer's email this was read from. */
  replyId?: string | undefined;
}

const CHANGE_TRIES = 3;

/**
 * Changes a job's status or outcome and writes the step to its history in one statement. A step that changes nothing
 * leaves no trace. The write applies only to the state that was read (and that `check` allowed): when another change
 * lands in between, it reads again. Returns null when there is no such job.
 */
export async function changeJob(
  prisma: PrismaClient,
  id: string,
  { status, outcome, at, by, backfilled = false, redate = false, replyId }: JobStep,
  data: Omit<Prisma.JobPostUpdateInput, 'origin' | 'history'> = {},
  check?: (job: JobWithMessage) => void,
): Promise<JobWithMessage | null> {
  for (let attempt = 1; ; attempt += 1) {
    const job = await findJobById(prisma, id);
    if (!job) return null;
    check?.(job);
    const from: JobEventOrigin = {
      kind: typeof data.kind === 'string' ? data.kind : job.kind,
      origin: job.origin,
      chatId: job.message?.chat.id ?? job.originMessage?.chat.id ?? null,
      sourceId: job.sourceId,
      emailAccountId: job.emailAccountId,
    };
    const history: NewJobEvent[] = [];
    const change: Prisma.JobPostUpdateInput = { ...data };
    if (status !== undefined && status !== job.status) {
      history.push({ ...from, type: 'status', from: job.status, to: status, by, at, backfilled, ...(replyId ? { replyId } : {}) });
      change.status = status;
      change.statusChangedAt = at;
    }
    const nextOutcome = status !== undefined && BEFORE_APPLYING.includes(status) ? null : outcome;
    if (nextOutcome !== undefined && nextOutcome !== job.outcome) {
      history.push({ ...from, type: 'outcome', from: job.outcome, to: nextOutcome, by, at, backfilled, ...(replyId ? { replyId } : {}) });
      change.outcome = nextOutcome;
      change.outcomeAt = nextOutcome === null ? null : at;
    }
    if (history.length > 0) change.history = { create: history };
    else if (redate && outcome && outcome === job.outcome && job.outcomeAt) {
      // A correction, not a new step: the step already in the history takes the right date.
      change.outcomeAt = at;
      change.history = { updateMany: { where: { type: 'outcome', to: outcome, at: job.outcomeAt }, data: { at } } };
    }
    try {
      return await prisma.jobPost.update({ where: { id, status: job.status, outcome: job.outcome }, data: change, include: jobInclude });
    } catch (error) {
      if (!isRecordMissing(error)) throw error;
      if (attempt === CHANGE_TRIES) throw new AppError(409, 'CONFLICT', 'This job changed at the same moment. Try again.');
    }
  }
}

/**
 * Updates a job only if its draft is still at this version and in one of these states (any, without statuses), in one
 * statement, so an approval can never land on text the owner did not see. open: and not closed by applying without it.
 * Returns false when nothing matched.
 */
export async function updateDraftIfCurrent(
  prisma: PrismaClient,
  id: string,
  current: { version: number; statuses?: string[]; open?: boolean },
  data: Prisma.JobPostUpdateManyMutationInput,
): Promise<boolean> {
  const result = await prisma.jobPost.updateMany({
    where: { id, draftVersion: current.version, ...(current.statuses ? { draftStatus: { in: current.statuses } } : {}), ...(current.open ? { AND: [draftOpenWhere(prisma)] } : {}) },
    data,
  });
  return result.count === 1;
}
