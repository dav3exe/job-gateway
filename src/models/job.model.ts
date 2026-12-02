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
      chat: { select: { role: true, name: true } },
    },
  },
} satisfies Prisma.JobPostInclude;

export type JobWithMessage = Prisma.JobPostGetPayload<{ include: typeof jobInclude }>;

export interface JobFilters {
  status?: string;
  source?: 'job_source' | 'self';
  sort?: 'created' | 'decided';
}

/** Job counts per status, monitored chats only. */
export async function countJobsByStatus(prisma: PrismaClient): Promise<Record<string, number>> {
  const rows = await prisma.jobPost.groupBy({
    by: ['status'],
    where: { message: { chat: { monitored: true } } },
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
      status: filters.status ?? { not: 'duplicate' },
      ...(decided ? { statusChangedAt: { not: null } } : {}),
      // Jobs from a chat that is no longer monitored are hidden, like its messages.
      message: { chat: { monitored: true, ...(filters.source ? { role: filters.source } : {}) } },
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

export function updateJob(
  prisma: PrismaClient,
  id: string,
  data: Prisma.JobPostUpdateInput,
): Promise<JobWithMessage> {
  return prisma.jobPost.update({ where: { id }, data, include: jobInclude });
}
