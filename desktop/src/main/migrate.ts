import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';

/**
 * Applies the gateway's migration SQL files in order (the app has no Prisma CLI). Each file runs once, in a
 * transaction, and is recorded in _desktop_migrations. Names start with Prisma's timestamp, so a plain sort is
 * the order Prisma applies them in. Before the first new one, the database is copied to gateway.pre-migrate.db
 * beside it (one copy, replaced each time).
 */
export function migrate(databasePath: string, migrationsDir: string): { total: number; appliedNow: number } {
  const db = new Database(databasePath);
  try {
    db.exec('create table if not exists _desktop_migrations (name text primary key, applied_at text not null)');
    const done = new Set(
      db
        .prepare('select name from _desktop_migrations')
        .all()
        .map((row) => (typeof row === 'object' && row !== null && 'name' in row ? String(row.name) : '')),
    );
    const names = readdirSync(migrationsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(join(migrationsDir, entry.name, 'migration.sql')))
      .map((entry) => entry.name)
      .sort();
    const pending = names.filter((name) => !done.has(name));
    // A brand-new database has nothing to lose.
    if (pending.length > 0 && done.size > 0) {
      const backup = `${databasePath.replace(/\.db$/, '')}.pre-migrate.db`;
      rmSync(backup, { force: true });
      db.prepare('vacuum into ?').run(backup);
    }
    // Prisma rebuilds a table with foreign keys off, but SQLite ignores that pragma inside a transaction: with
    // them on, dropping the old table would cascade-delete every row linked to it. So they go off outside the
    // transaction, and it checks them itself before it commits. Only links it breaks count: an older database may
    // already hold some, and those must not block every later update.
    const brokenLinks = (): number => {
      const rows = db.pragma('foreign_key_check');
      return Array.isArray(rows) ? rows.length : 0;
    };
    db.pragma('foreign_keys = OFF');
    try {
      for (const name of pending) {
        const sql = readFileSync(join(migrationsDir, name, 'migration.sql'), 'utf8');
        db.transaction(() => {
          const before = brokenLinks();
          db.exec(sql);
          const broken = brokenLinks() - before;
          if (broken > 0) {
            throw new Error(`The update ${name} was not applied, because it would have left ${String(broken)} records linked to records that no longer exist.`);
          }
          db.prepare('insert into _desktop_migrations (name, applied_at) values (?, ?)').run(name, new Date().toISOString());
        })();
      }
    } finally {
      db.pragma('foreign_keys = ON');
    }
    return { total: names.length, appliedNow: pending.length };
  } finally {
    db.close();
  }
}
