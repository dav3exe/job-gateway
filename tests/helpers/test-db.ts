import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inject } from 'vitest';
import { createPrismaClient, type PrismaClient } from '../../src/lib/prisma.js';

export interface TestDb {
  prisma: PrismaClient;
  cleanup: () => Promise<void>;
}

/** A fresh copy of the migrated template database. Never touches data/gateway.db. */
export function createTestDb(): TestDb {
  const dir = mkdtempSync(join(tmpdir(), 'wag-db-'));
  const path = join(dir, 'test.db');
  copyFileSync(inject('templateDbPath'), path);
  const prisma = createPrismaClient(`file:${path}`);
  return {
    prisma,
    cleanup: async () => {
      await prisma.$disconnect();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
