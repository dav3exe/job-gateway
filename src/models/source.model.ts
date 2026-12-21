import type { Prisma } from '../generated/prisma/client.js';
import type { PrismaClient } from '../lib/prisma.js';

const sourceInclude = { _count: { select: { jobs: true, listings: true } } } satisfies Prisma.SourceInclude;

export type SourceWithCount = Prisma.SourceGetPayload<{ include: typeof sourceInclude }>;

/** Newest first, by creation time then id. Returns one extra row so the caller can tell if more exist. */
export function findSourcesPage(
  prisma: PrismaClient,
  filters: { enabled?: boolean },
  cursor: { at: Date; id: string } | undefined,
  limit: number,
): Promise<SourceWithCount[]> {
  return prisma.source.findMany({
    where: {
      ...(filters.enabled !== undefined ? { enabled: filters.enabled } : {}),
      ...(cursor ? { OR: [{ createdAt: { lt: cursor.at } }, { createdAt: cursor.at, id: { lt: cursor.id } }] } : {}),
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    include: sourceInclude,
  });
}

export function findSourceById(prisma: PrismaClient, id: string): Promise<SourceWithCount | null> {
  return prisma.source.findUnique({ where: { id }, include: sourceInclude });
}

export function createSource(prisma: PrismaClient, data: Prisma.SourceCreateInput): Promise<SourceWithCount> {
  return prisma.source.create({ data, include: sourceInclude });
}

export function updateSource(prisma: PrismaClient, id: string, data: Prisma.SourceUpdateInput): Promise<SourceWithCount> {
  return prisma.source.update({ where: { id }, data, include: sourceInclude });
}

/** Its jobs stay (their sourceId is cleared by the database). */
export async function deleteSource(prisma: PrismaClient, id: string): Promise<void> {
  await prisma.source.delete({ where: { id } });
}
