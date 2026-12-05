import type { Prisma } from '../generated/prisma/client.js';
import type { PrismaClient } from '../lib/prisma.js';

const jobInclude = {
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
      chat: { select: { role: true, name: true, jid: true } },
    },
  },
  source: { select: { id: true, name: true, url: true } },
} satisfies Prisma.JobPostInclude;

export type JobWithMessage = Prisma.JobPostGetPayload<{ include: typeof jobInclude }>;

export type JobSourceFilter = 'job_source' | 'self' | 'website';

export interface JobFilters {
  status?: string;
  source?: JobSourceFilter;
  /** One website's jobs. */
  sourceId?: string;
  sort?: 'created' | 'decided';
}

/**
 * Which jobs are visible: chat jobs only while their chat is monitored (like its messages), and
 * every job an agent reported from a website. Relation filters fail silently, so this lives in one place.
 */
function visibleJobs(source?: JobSourceFilter, sourceId?: string): Prisma.JobPostWhereInput {
  if (sourceId) return { messageId: null, sourceId };
  if (source === 'website') return { messageId: null };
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
      AND: [visibleJobs(filters.source, filters.sourceId)],
      status: filters.status ?? { not: 'duplicate' },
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
