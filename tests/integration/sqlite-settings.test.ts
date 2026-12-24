import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useWriteAheadLog } from '../../src/lib/prisma.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

let db: TestDb;

beforeEach(() => {
  db = createTestDb();
});

afterEach(async () => {
  await db.cleanup();
});

describe('SQLite settings', () => {
  it('waits on a locked database and switches it to write-ahead logging at start', async () => {
    const pragma = async (name: string) => Object.values((await db.prisma.$queryRawUnsafe<Record<string, unknown>[]>(`PRAGMA ${name}`))[0] ?? {})[0];

    expect(Number(await pragma('busy_timeout'))).toBe(5_000);
    await useWriteAheadLog(db.prisma);
    expect(await pragma('journal_mode')).toBe('wal');
    // Prisma's own queries keep working on it.
    expect(await db.prisma.chat.count()).toBe(0);
  });
});
