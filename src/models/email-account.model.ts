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
