import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { PrismaPg } from '@prisma/adapter-pg';
import { createDb, type Db } from '@/lib/db';

const MIGRATIONS = join(import.meta.dirname, '..', '..', 'prisma', 'migrations');

export interface TestDb {
  db: Db;
  /** Rows in a table, read straight from PGlite (see `reset`). */
  rows: (table: 'users' | 'saved_gateways' | 'website_sources' | 'website_jobs' | 'website_captures' | 'website_instructions' | 'website_changes' | 'agent_keys' | 'skills' | 'skill_versions' | 'skill_suggestions' | 'notices') => Promise<number>;
  /** Empties every table between tests. */
  reset: () => Promise<void>;
  close: () => Promise<void>;
}

/**
 * A real Postgres for the tests with nothing to install or download: PGlite (Postgres compiled to WebAssembly)
 * in memory, served over the Postgres protocol on a free port, with the dashboard's migrations applied.
 * The app reaches Neon through the Neon adapter; the tests use the plain Postgres one, the same queries.
 *
 * PGlite's socket server drops a connection after any SQL error (a unique index refusing a row, say), which
 * real Postgres does not; the pool opens a new one on its next turn. Checks made right after an expected
 * error, and the reset between tests, therefore go to PGlite directly.
 */
export async function createTestDb(): Promise<TestDb> {
  const pglite = await PGlite.create();
  for (const name of readdirSync(MIGRATIONS).filter((entry) => !entry.endsWith('.toml')).sort()) {
    await pglite.exec(readFileSync(join(MIGRATIONS, name, 'migration.sql'), 'utf8'));
  }
  const server = new PGLiteSocketServer({ db: pglite, port: 0, host: '127.0.0.1' });
  await server.start();
  // PGlite takes one connection at a time.
  const db = createDb(new PrismaPg({ connectionString: `postgresql://postgres@${server.getServerConn()}/postgres`, max: 1 }));
  return {
    db,
    rows: async (table) => {
      const result = await pglite.query<{ count: number }>(`SELECT count(*)::int AS count FROM "${table}"`);
      return result.rows[0]?.count ?? 0;
    },
    reset: async () => {
      await pglite.exec('TRUNCATE "users", "skills", "notices", "site_settings" CASCADE');
      // If the last test ended on an expected SQL error, the pool's connection is gone: this first query finds
      // that out (and fails), so the pool opens a fresh connection before the next test's first query.
      await db.$queryRaw`SELECT 1`.catch(() => undefined);
    },
    close: async () => {
      await db.$disconnect();
      await server.stop();
      await pglite.close();
    },
  };
}
