import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

interface Db {
  exec: (sql: string) => void;
  prepare: (sql: string) => { all: () => unknown[] };
  close: () => void;
}
// The desktop app's own file (CommonJS, its own tsconfig), loaded at run time like agent-instructions.test.ts;
// better-sqlite3 the same way, since this project only has it through Prisma's adapter.
const desktopModule = '../desktop/src/main/migrate.ts';
const { migrate } = (await import(desktopModule)) as { migrate: (databasePath: string, migrationsDir: string) => { total: number; appliedNow: number } };
const sqliteModule = 'better-sqlite3';
const { default: Database } = (await import(sqliteModule)) as { default: new (path: string) => Db };

const root = mkdtempSync(join(tmpdir(), 'wag-migrate-'));
let made = 0;

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

function query(path: string, sql: string): unknown[] {
  const db = new Database(path);
  try {
    return db.prepare(sql).all();
  } finally {
    db.close();
  }
}

/** A database with a Parent and a Child row linked to it (deleted with it), and a folder to add migrations to. */
function linkedDatabase() {
  made += 1;
  const folder = join(root, `case-${String(made)}`);
  const migrations = join(folder, 'migrations');
  const add = (name: string, sql: string) => {
    mkdirSync(join(migrations, name), { recursive: true });
    writeFileSync(join(migrations, name, 'migration.sql'), sql);
  };
  add(
    '20260101000000_base',
    `CREATE TABLE "Parent" ("id" INTEGER NOT NULL PRIMARY KEY);
     CREATE TABLE "Child" ("id" INTEGER NOT NULL PRIMARY KEY, "parentId" INTEGER NOT NULL REFERENCES "Parent" ("id") ON DELETE CASCADE);
     INSERT INTO "Parent" ("id") VALUES (1);
     INSERT INTO "Child" ("id", "parentId") VALUES (1, 1);`,
  );
  const database = join(folder, 'gateway.db');
  migrate(database, migrations);
  return { folder, migrations, database, add };
}

describe('desktop database updates', () => {
  it('applies every gateway migration on a new database, then none the second time', () => {
    const database = join(root, 'real.db');
    const migrations = join(import.meta.dirname, '..', 'prisma', 'migrations');

    const first = migrate(database, migrations);
    const second = migrate(database, migrations);

    expect(first.total).toBeGreaterThan(0);
    expect(first.appliedNow).toBe(first.total);
    expect(second).toEqual({ total: first.total, appliedNow: 0 });
    expect(query(database, "select name from sqlite_master where type = 'table' and name = 'Message'")).toHaveLength(1);
  });

  it('keeps linked rows when a migration rebuilds a table the way Prisma does, after a backup', () => {
    const { folder, migrations, database, add } = linkedDatabase();
    add(
      '20260102000000_redefine_parent',
      `PRAGMA defer_foreign_keys=ON;
       PRAGMA foreign_keys=OFF;
       CREATE TABLE "new_Parent" ("id" INTEGER NOT NULL PRIMARY KEY, "name" TEXT);
       INSERT INTO "new_Parent" ("id") SELECT "id" FROM "Parent";
       DROP TABLE "Parent";
       ALTER TABLE "new_Parent" RENAME TO "Parent";
       PRAGMA foreign_keys=ON;
       PRAGMA defer_foreign_keys=OFF;`,
    );

    expect(migrate(database, migrations)).toEqual({ total: 2, appliedNow: 1 });
    expect(query(database, 'select "id" from "Child"')).toHaveLength(1);
    expect(existsSync(join(folder, 'gateway.pre-migrate.db'))).toBe(true);
  });

  it('rolls back a migration that leaves rows pointing at deleted ones', () => {
    const { migrations, database, add } = linkedDatabase();
    add('20260102000000_orphan', 'DELETE FROM "Parent"; CREATE TABLE "Extra" ("id" INTEGER);');

    expect(() => migrate(database, migrations)).toThrow(/The update 20260102000000_orphan was not applied, because it would have left 1 records/);
    expect(query(database, 'select "id" from "Parent"')).toHaveLength(1);
    expect(query(database, "select name from sqlite_master where name = 'Extra'")).toHaveLength(0);
    expect(query(database, "select name from _desktop_migrations where name = '20260102000000_orphan'")).toHaveLength(0);
  });

  it('is not blocked by broken links that were already there', () => {
    const { migrations, database, add } = linkedDatabase();
    const db = new Database(database);
    db.exec('PRAGMA foreign_keys=OFF; INSERT INTO "Child" ("id", "parentId") VALUES (2, 99);');
    db.close();
    add('20260102000000_extra', 'CREATE TABLE "Extra" ("id" INTEGER);');

    expect(migrate(database, migrations)).toEqual({ total: 2, appliedNow: 1 });
  });
});
