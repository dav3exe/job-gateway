import type { Prisma } from '../generated/prisma/client.js';
import { chatPlatformWhere } from '../lib/platform.js';
import type { PrismaClient } from '../lib/prisma.js';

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

/** Visible jobs with a draft in this state (drafts waiting for the owner, approved ones waiting to be sent). */
export function countJobsWithDraft(prisma: PrismaClient, draftStatus: string, kind?: 'job' | 'opportunity'): Promise<number> {
  return prisma.jobPost.count({ where: { AND: [visibleJobs()], draftStatus, ...(kind ? { kind } : {}) } });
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
      AND: [visibleJobs(filters.source, filters.sourceId, filters.platform)],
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

export function findJobById(prisma: PrismaClient, id: string): Promise<JobWithMessage | null> {
  return prisma.jobPost.findUnique({ where: { id }, include: jobInclude });
}

export function findJobByMessageId(prisma: PrismaClient, messageId: string): Promise<JobWithMessage | null> {
  return prisma.jobPost.findUnique({ where: { messageId }, include: jobInclude });
}

export function findJobByUrl(prisma: PrismaClient, url: string): Promise<JobWithMessage | null> {
  return prisma.jobPost.findUnique({ where: { url }, include: jobInclude });
}

export function createJob(prisma: PrismaClient, data: Prisma.JobPostUncheckedCreateInput & { origin: JobOrigin }): Promise<JobWithMessage> {
  return prisma.jobPost.create({ data, include: jobInclude });
}

export function updateJob(
  prisma: PrismaClient,
  id: string,
  data: Omit<Prisma.JobPostUpdateInput, 'origin'>,
): Promise<JobWithMessage> {
  return prisma.jobPost.update({ where: { id }, data, include: jobInclude });
}

/**
 * Updates a job only if its draft is still at this version and in one of these states, in one
 * statement, so an approval can never land on text the owner did not see. Returns false when nothing matched.
 */
export async function updateDraftIfCurrent(
  prisma: PrismaClient,
  id: string,
  current: { version: number; statuses: string[] },
  data: Prisma.JobPostUpdateManyMutationInput,
): Promise<boolean> {
  const result = await prisma.jobPost.updateMany({
    where: { id, draftVersion: current.version, draftStatus: { in: current.statuses } },
    data,
  });
  return result.count === 1;
}
