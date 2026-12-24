import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { Prisma, PrismaClient } from '../generated/prisma/client.js';

/** A write that finds the database locked by another connection waits up to 5 s instead of failing at once. */
export function createPrismaClient(databaseUrl: string): PrismaClient {
  const adapter = new PrismaBetterSqlite3({ url: databaseUrl, timeout: 5_000 });
  return new PrismaClient({ adapter });
}

/**
 * Write-ahead logging: readers no longer wait for a writer, so a burst of writes does not end in "database is
 * locked". SQLite keeps the mode in the file, so running this once at start covers every later connection.
 */
export async function useWriteAheadLog(prisma: PrismaClient): Promise<void> {
  await prisma.$queryRawUnsafe('PRAGMA journal_mode = WAL');
}

/** A unique index refused the write (P2002): the record already exists. */
export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

/** An update matched nothing (P2025): the record is gone, or no longer in the state the update asked for. */
export function isRecordMissing(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025';
}

export type { Prisma, PrismaClient };
