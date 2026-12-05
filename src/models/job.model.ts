import type { Prisma } from '../generated/prisma/client.js';
import { chatPlatformWhere } from '../lib/platform.js';
import type { PrismaClient } from '../lib/prisma.js';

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
      chat: { select: { id: true, role: true, name: true, jid: true } },
    },
  },
  source: { select: { id: true, name: true, url: true } },
} satisfies Prisma.JobPostInclude;

export type JobWithMessage = Prisma.JobPostGetPayload<{ include: typeof jobInclude }>;

export type JobSourceFilter = 'job_source' | 'self' | 'website';
export type JobPlatformFilter = 'whatsapp' | 'telegram' | 'web' | 'email';

export interface JobFilters {
  status?: string;
  source?: JobSourceFilter;
  platform?: JobPlatformFilter[];
  /** One website's jobs. */
  sourceId?: string;
  kind?: 'job' | 'opportunity';
  sort?: 'created' | 'decided';
}

/**
 * Which jobs are visible: chat jobs only while their chat is monitored (like its messages), and
 * every job an agent reported from a website. Relation filters fail silently, so this lives in one place.
 */
function onePlatform(platform: JobPlatformFilter, source?: JobSourceFilter): Prisma.JobPostWhereInput {
  // Jobs without a message come from websites (reported by an agent or the owner) or from alert emails (the gateway).
  if (platform === 'email') return { messageId: null, createdBy: 'gateway' };
  if (platform === 'web') return { messageId: null, NOT: { createdBy: 'gateway' } };
  return { message: { chat: { monitored: true, ...(source ? { role: source } : {}), ...chatPlatformWhere(platform) } } };
}

function visibleJobs(source?: JobSourceFilter, sourceId?: string, platforms?: JobPlatformFilter[]): Prisma.JobPostWhereInput {
  if (sourceId) return { messageId: null, sourceId };
  if (source === 'website') return { messageId: null };
  if (platforms && platforms.length > 0) return { OR: platforms.map((platform) => onePlatform(platform, source)) };
  if (source) return { message: { chat: { monitored: true, role: source } } };
  return { OR: [{ messageId: null }, { message: { chat: { monitored: true } } }] };
}

/** Job counts per status, visible jobs only. */
export async function countJobsByStatus(prisma: PrismaClient): Promise<Record<string, number>> {
  const rows = await prisma.jobPost.groupBy({
    by: ['status'],
    where: visibleJobs(),
    _count: { _all: true },
  });
  return Object.fromEntries(rows.map((row) => [row.status, row._count._all]));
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

export function createJob(prisma: PrismaClient, data: Prisma.JobPostUncheckedCreateInput): Promise<JobWithMessage> {
  return prisma.jobPost.create({ data, include: jobInclude });
}

export function updateJob(
  prisma: PrismaClient,
  id: string,
  data: Prisma.JobPostUpdateInput,
): Promise<JobWithMessage> {
  return prisma.jobPost.update({ where: { id }, data, include: jobInclude });
}
