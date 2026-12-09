import type { EmailAccount, Prisma } from '../generated/prisma/client.js';
import type { PrismaClient } from '../lib/prisma.js';

export type { EmailAccount };

/** Every inbox, oldest first (the order they were added). There are few: the service caps them. */
export function findEmailAccounts(prisma: PrismaClient, filters: { enabled?: boolean } = {}): Promise<EmailAccount[]> {
  return prisma.emailAccount.findMany({
    where: filters.enabled !== undefined ? { enabled: filters.enabled } : {},
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
}

export function findEmailAccountById(prisma: PrismaClient, id: string): Promise<EmailAccount | null> {
  return prisma.emailAccount.findUnique({ where: { id } });
}

export function findEmailAccountByAddress(prisma: PrismaClient, address: string): Promise<EmailAccount | null> {
  return prisma.emailAccount.findUnique({ where: { address } });
}

/** Jobs read from each of these inboxes (duplicates left out), by inbox id; inboxes with none are missing. */
export async function countInboxJobs(prisma: PrismaClient, ids: string[]): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map();
  const rows = await prisma.jobPost.groupBy({
    by: ['emailAccountId'],
    where: { emailAccountId: { in: ids }, status: { not: 'duplicate' } },
    _count: { _all: true },
  });
  return new Map(rows.flatMap((row) => (row.emailAccountId ? [[row.emailAccountId, row._count._all] as const] : [])));
}

/** Inboxes with instructions or their own send setting. Ids only, never addresses: agents read this. */
export function findInboxesWithInstructions(prisma: PrismaClient) {
  return prisma.emailAccount.findMany({
    where: { OR: [{ instructions: { not: null } }, { sendPolicy: { not: null } }] },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true, instructions: true, sendPolicy: true },
  });
}

export function countEmailAccounts(prisma: PrismaClient): Promise<number> {
  return prisma.emailAccount.count();
}

export function createEmailAccount(prisma: PrismaClient, data: Prisma.EmailAccountCreateInput): Promise<EmailAccount> {
  return prisma.emailAccount.create({ data });
}

export function updateEmailAccount(prisma: PrismaClient, id: string, data: Prisma.EmailAccountUpdateInput): Promise<EmailAccount> {
  return prisma.emailAccount.update({ where: { id }, data });
}

/**
 * For the background check: changes nothing (and does not throw) when the inbox was removed while it
 * was being read.
 */
export async function recordEmailAccountCheck(prisma: PrismaClient, id: string, data: Prisma.EmailAccountUpdateManyMutationInput): Promise<void> {
  await prisma.emailAccount.updateMany({ where: { id }, data });
}

/** Jobs already found through it stay. */
export async function deleteEmailAccount(prisma: PrismaClient, id: string): Promise<void> {
  await prisma.emailAccount.delete({ where: { id } });
}
