import { randomBytes } from 'node:crypto';
import { cpSync, existsSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import { basename, join } from 'node:path';
import { parseEnv } from 'node:util';
import Database from 'better-sqlite3';
import type { GatewayKeys, TelegramApp } from './keys.js';

/**
 * Moving a gateway that was run from its project folder (npm start, with a .env file) into this app: its data
 * folder (database, media, pictures, models) and the keys from its .env. The database holds the WhatsApp and
 * Telegram links and the alert inboxes, encrypted with AUTH_ENCRYPTION_KEY, so that key comes along unchanged;
 * the agent key too, so the owner's AI agents keep working.
 */
export interface ImportSource {
  folder: string;
  keys: GatewayKeys;
  telegram: TelegramApp | null;
  /** The port the old gateway listened on, to check it is stopped. */
  port: number;
}

/** Old copies and logs are left behind: backups (gateway.backup-*.db, *.bak, *.before-*) and the logs folder. */
export function isImported(path: string): boolean {
  const name = basename(path);
  if (name === 'logs') return false;
  if (/^gateway\.backup-.*\.db$/.test(name) || name.endsWith('.bak') || name.includes('.before-')) return false;
  return true;
}

/** Reads and checks the folder: refuses with a plain reason when it is not a gateway folder. */
export function readImportSource(folder: string): ImportSource {
  const envFile = join(folder, '.env');
  if (!existsSync(envFile) || !existsSync(join(folder, 'data', 'gateway.db'))) {
    throw new Error('That folder is not a gateway: it needs a .env file and data/gateway.db. Choose the job-gateway project folder.');
  }
  const env = parseEnv(readFileSync(envFile, 'utf8'));
  const apiKey = env.API_KEY ?? '';
  const encryptionKey = env.AUTH_ENCRYPTION_KEY ?? '';
  if (apiKey.length < 32) throw new Error('Its .env has no API_KEY (at least 32 characters).');
  if (Buffer.from(encryptionKey, 'base64').length !== 32) throw new Error('Its .env has no valid AUTH_ENCRYPTION_KEY, so its WhatsApp, Telegram and inbox logins cannot be read.');
  const agentApiKey = env.AGENT_API_KEY && env.AGENT_API_KEY.length >= 32 && env.AGENT_API_KEY !== apiKey ? env.AGENT_API_KEY : null;
  if (env.DATABASE_URL && env.DATABASE_URL !== 'file:./data/gateway.db') throw new Error('Its .env keeps the database somewhere other than data/gateway.db; move it there first.');
  if (env.MEDIA_DIR && env.MEDIA_DIR !== 'data/media') throw new Error('Its .env keeps media somewhere other than data/media; move it there first.');
  const apiId = Number(env.TELEGRAM_API_ID);
  const apiHash = (env.TELEGRAM_API_HASH ?? '').toLowerCase();
  const telegram = Number.isInteger(apiId) && apiId > 0 && /^[a-f0-9]{32}$/.test(apiHash) ? { apiId, apiHash } : null;
  const port = Number(env.PORT ?? 4100);
  return {
    folder,
    // No agent key in the old .env, or the same as the owner key (the gateway refuses that): a new one, as on a first start.
    keys: { apiKey, agentApiKey: agentApiKey ?? randomBytes(32).toString('hex'), encryptionKey },
    telegram,
    port: Number.isInteger(port) && port > 0 && port < 65_536 ? port : 4100,
  };
}

/** True when something answers on 127.0.0.1:port (the old gateway is still running). */
export function portInUse(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host: '127.0.0.1', port });
    socket.setTimeout(1000);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', () => {
      resolve(false);
    });
  });
}

/**
 * Copies the data folder into the app's data folder (`<dataDir>/data`) and records the migrations the old
 * gateway already applied (Prisma's _prisma_migrations) so the app does not run them again; newer ones run on
 * the next start. All of it happens in `data.importing` beside it; only when that is complete does what was
 * there move to `data.before-import-<time>` and the copy take its place, so a failed import leaves the app's
 * data as it was. Returns the folder the earlier data was moved to, if any.
 */
export function copyGatewayData(source: ImportSource, dataDir: string, now = new Date()): string | null {
  const target = join(dataDir, 'data');
  const staging = join(dataDir, 'data.importing');
  let kept: string | null = null;
  try {
    rmSync(staging, { recursive: true, force: true });
    cpSync(join(source.folder, 'data'), staging, { recursive: true, filter: isImported });

    const db = new Database(join(staging, 'gateway.db'), { fileMustExist: true });
    try {
      const hasPrisma = db.prepare("select 1 from sqlite_master where type = 'table' and name = '_prisma_migrations'").all().length > 0;
      if (!hasPrisma) throw new Error('Its database has no record of its migrations (_prisma_migrations), so it cannot be updated safely.');
      db.exec('create table if not exists _desktop_migrations (name text primary key, applied_at text not null)');
      db.exec(
        `insert or ignore into _desktop_migrations (name, applied_at)
         select migration_name, coalesce(finished_at, '${now.toISOString()}') from _prisma_migrations
         where finished_at is not null and rolled_back_at is null`,
      );
    } finally {
      db.close();
    }

    if (existsSync(target)) {
      kept = join(dataDir, `data.before-import-${now.toISOString().replace(/[:.]/g, '-')}`);
      renameSync(target, kept);
    }
    renameSync(staging, target);
    return kept;
  } catch (error) {
    // The earlier data goes back if it was already moved aside; the half-made copy goes.
    if (kept && !existsSync(target)) renameSync(kept, target);
    rmSync(staging, { recursive: true, force: true });
    throw error;
  }
}
