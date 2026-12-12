import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';

/**
 * Applies the gateway's migration SQL files in order (the app has no Prisma CLI). Each file runs once, in a
 * transaction, and is recorded in _desktop_migrations.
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
    let appliedNow = 0;
    for (const name of names) {
      if (done.has(name)) continue;
      const sql = readFileSync(join(migrationsDir, name, 'migration.sql'), 'utf8');
      db.transaction(() => {
        db.exec(sql);
        db.prepare('insert into _desktop_migrations (name, applied_at) values (?, ?)').run(name, new Date().toISOString());
      })();
      appliedNow += 1;
    }
    return { total: names.length, appliedNow };
  } finally {
    db.close();
  }
}
