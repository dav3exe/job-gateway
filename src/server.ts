import { existsSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { createLogger } from './lib/logger.js';
import { createPrismaClient } from './lib/prisma.js';
import { BackfillService } from './services/backfill.service.js';
import { IngestService } from './services/ingest.service.js';
import { BaileysAdapter } from './whatsapp/baileys-adapter.js';

const seedFileSchema = z.object({ selfJids: z.array(z.string().min(1)).min(1) });

async function main(): Promise<void> {
  const env = loadEnv();
  assertSafeHost(env.HOST, env.ALLOW_REMOTE);
  const logger = createLogger(env.LOG_LEVEL);
  const prisma = createPrismaClient(env.DATABASE_URL);
  const ingest = new IngestService(
    prisma,
    { targetGroupName: env.TARGET_GROUP_NAME, selfMarker: env.SELF_MARKER },
    logger,
  );

  if (env.SELF_SEED_FILE && existsSync(env.SELF_SEED_FILE)) {
    const seed = seedFileSchema.parse(JSON.parse(readFileSync(env.SELF_SEED_FILE, 'utf8')));
    await ingest.seedSelf(seed.selfJids);
  }

  let shuttingDown = false;
  let backfillStarted = false;
  const startBackfill = (): void => {
    if (backfillStarted || env.BACKFILL_PAGES === 0) return;
    backfillStarted = true;
    // Let the initial history sync land first, so the anchor is the true oldest message.
    setTimeout(() => {
      const backfill = new BackfillService(prisma, adapter, logger);
      backfill
        .backfillRole('job_source', {
          maxPages: env.BACKFILL_PAGES,
          pageSize: 50,
          waitMs: 30_000,
          pollMs: 500,
          pauseMs: 2_000,
        })
        .then((results) => {
          for (const result of results) logger.info({ ...result }, 'Backfill finished');
        })
        .catch((error: unknown) => {
          logger.error({ err: error }, 'Backfill failed');
        });
    }, 15_000);
  };

  const adapter = new BaileysAdapter({
    prisma,
    encryptionKey: Buffer.from(env.AUTH_ENCRYPTION_KEY, 'base64'),
    logger,
    baileysLogLevel: env.BAILEYS_LOG_LEVEL,
    syncFullHistory: env.SYNC_FULL_HISTORY,
    sink: {
      onChats: (chats) => ingest.upsertChats(chats),
      onEvents: async (events, origin) => {
        const stats = await ingest.ingest(events, origin);
        if (stats.stored + stats.edited + stats.revoked + stats.duplicates > 0) {
          logger.info({ origin, ...stats }, 'Messages ingested');
        }
      },
      onConnected: startBackfill,
    },
    onFatal: (reason) => {
      logger.error(reason);
      void shutdown(1);
    },
  });

  const app = createApp({ prisma, whatsapp: adapter, apiKey: env.API_KEY, logger });
  const server = app.listen(env.PORT, env.HOST, () => {
    logger.info({ host: env.HOST, port: env.PORT }, 'API listening');
  });
  server.on('error', (error) => {
    logger.error({ err: error }, 'API server failed');
    void shutdown(1);
  });

  async function shutdown(code: number): Promise<void> {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('Shutting down');
    await new Promise<void>((resolve) => server.close(() => { resolve(); }));
    await adapter.stop();
    await prisma.$disconnect();
    process.exit(code);
  }

  process.on('SIGINT', () => void shutdown(0));
  process.on('SIGTERM', () => void shutdown(0));
  await adapter.start();
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost']);

/** Refuses to expose the API beyond this machine unless ALLOW_REMOTE=true was set on purpose. */
function assertSafeHost(host: string, allowRemote: boolean): void {
  if (!LOOPBACK_HOSTS.has(host) && !allowRemote) {
    throw new Error(`HOST=${host} would expose the API to other devices. Use 127.0.0.1, or set ALLOW_REMOTE=true deliberately.`);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
