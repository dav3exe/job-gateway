import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
// The desktop app's own file (CommonJS, its own tsconfig), loaded at run time like agent-instructions.test.ts.
const desktopModule = '../desktop/src/main/import-gateway.ts';
interface Source {
  folder: string;
  keys: { apiKey: string; agentApiKey: string; encryptionKey: string };
  telegram: null;
  port: number;
}
const { readImportSource, copyGatewayData } = (await import(desktopModule)) as {
  readImportSource: (folder: string) => { keys: { apiKey: string; agentApiKey: string } };
  copyGatewayData: (source: Source, dataDir: string, now?: Date) => string | null;
};
interface Db {
  exec: (sql: string) => void;
  prepare: (sql: string) => { all: () => unknown[] };
  close: () => void;
}
const sqliteModule = 'better-sqlite3';
const { default: Database } = (await import(sqliteModule)) as { default: new (path: string) => Db };

const folder = mkdtempSync(join(tmpdir(), 'wag-import-'));
mkdirSync(join(folder, 'data'));
writeFileSync(join(folder, 'data', 'gateway.db'), '');

afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
});

describe('importing a gateway into the desktop app', () => {
  const owner = 'o'.repeat(40);
  const keysFrom = (agent: string) => {
    writeFileSync(join(folder, '.env'), `API_KEY=${owner}\nAGENT_API_KEY=${agent}\nAUTH_ENCRYPTION_KEY=${Buffer.alloc(32).toString('base64')}\n`);
    return readImportSource(folder).keys;
  };

  it('keeps the agent key', () => {
    expect(keysFrom('a'.repeat(40))).toMatchObject({ apiKey: owner, agentApiKey: 'a'.repeat(40) });
  });

  it('makes a new agent key when the old one is the owner key', () => {
    const keys = keysFrom(owner);

    expect(keys.apiKey).toBe(owner);
    expect(keys.agentApiKey).toMatch(/^[a-f0-9]{64}$/);
  });
});

describe('copying the imported data in', () => {
  const now = new Date('2026-12-24T10:00:00.000Z');
  let made = 0;

  /** An old gateway's folder (its database, a picture and a backup to leave behind) and the app's data folder. */
  function folders(withMigrationRecord: boolean) {
    made += 1;
    const source = join(folder, `source-${String(made)}`);
    mkdirSync(join(source, 'data', 'media'), { recursive: true });
    writeFileSync(join(source, 'data', 'media', 'picture.jpg'), 'picture');
    writeFileSync(join(source, 'data', 'gateway.backup-old.db'), '');
    const db = new Database(join(source, 'data', 'gateway.db'));
    if (withMigrationRecord) {
      db.exec(`CREATE TABLE _prisma_migrations (migration_name TEXT, finished_at TEXT, rolled_back_at TEXT);
               INSERT INTO _prisma_migrations VALUES ('20260101000000_init', '2026-01-01T00:00:00.000Z', NULL);`);
    } else {
      db.exec('CREATE TABLE "Message" ("id" TEXT)');
    }
    db.close();
    const dataDir = join(folder, `app-${String(made)}`);
    mkdirSync(join(dataDir, 'data'), { recursive: true });
    writeFileSync(join(dataDir, 'data', 'earlier.txt'), 'earlier');
    const key = 'k'.repeat(40);
    return { source: { folder: source, keys: { apiKey: key, agentApiKey: key, encryptionKey: key }, telegram: null, port: 4100 }, dataDir };
  }

  it('swaps the copy in and keeps the earlier data beside it', () => {
    const { source, dataDir } = folders(true);

    const kept = copyGatewayData(source, dataDir, now);

    expect(kept).toBe(join(dataDir, 'data.before-import-2026-12-24T10-00-00-000Z'));
    expect(existsSync(join(dataDir, 'data.before-import-2026-12-24T10-00-00-000Z', 'earlier.txt'))).toBe(true);
    expect(existsSync(join(dataDir, 'data', 'media', 'picture.jpg'))).toBe(true);
    expect(existsSync(join(dataDir, 'data', 'gateway.backup-old.db'))).toBe(false);
    expect(existsSync(join(dataDir, 'data.importing'))).toBe(false);
    const db = new Database(join(dataDir, 'data', 'gateway.db'));
    expect(db.prepare('select name from _desktop_migrations').all()).toEqual([{ name: '20260101000000_init' }]);
    db.close();
  });

  it('leaves the app data as it was when the old database cannot be checked', () => {
    const { source, dataDir } = folders(false);

    expect(() => copyGatewayData(source, dataDir, now)).toThrow(/_prisma_migrations/);
    expect(readdirSync(dataDir)).toEqual(['data']);
    expect(readdirSync(join(dataDir, 'data'))).toEqual(['earlier.txt']);
  });
});
