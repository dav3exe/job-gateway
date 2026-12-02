import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { GatewayEvents } from './lib/events.js';
import { createLogger } from './lib/logger.js';
import { sealMediaRef } from './lib/media-ref.js';
import { createPrismaClient } from './lib/prisma.js';
import { BackfillService } from './services/backfill.service.js';
import { IngestService } from './services/ingest.service.js';
import { JobService } from './services/job.service.js';
import { MediaService } from './services/media.service.js';
import { createTesseractEngine, OcrService } from './services/ocr.service.js';
import { ProcessingService } from './services/processing.service.js';
import { RetentionService } from './services/retention.service.js';
import { BaileysAdapter } from './whatsapp/baileys-adapter.js';

const seedFileSchema = z.object({ selfJids: z.array(z.string().min(1)).min(1) });

async function main(): Promise<void> {
  const env = loadEnv();
  assertSafeHost(env.HOST, env.ALLOW_REMOTE);
  const logger = createLogger(env.LOG_LEVEL);
  const prisma = createPrismaClient(env.DATABASE_URL);
  const encryptionKey = Buffer.from(env.AUTH_ENCRYPTION_KEY, 'base64');
  const mediaDir = resolve(env.MEDIA_DIR);
  const events = new GatewayEvents();

  const ingest = new IngestService(
    prisma,
    { targetGroupName: env.TARGET_GROUP_NAME, selfMarker: env.SELF_MARKER },
    logger,
    { sealMediaRef: (ref) => sealMediaRef(ref, encryptionKey), events },
  );

  if (env.SELF_SEED_FILE && existsSync(env.SELF_SEED_FILE)) {
    const seed = seedFileSchema.parse(JSON.parse(readFileSync(env.SELF_SEED_FILE, 'utf8')));
    await ingest.seedSelf(seed.selfJids);
  }

  let shuttingDown = false;
  let connectedOnce = false;
  // Runs once per start, after the initial history sync has had time to land.
  const afterFirstConnect = (): void => {
    if (connectedOnce) return;
    connectedOnce = true;
    setTimeout(() => {
      const backfill = new BackfillService(prisma, adapter, logger);
      void (async () => {
        try {
          const refreshed = await backfill.refreshMissingMedia();
          if (refreshed > 0) logger.info({ chats: refreshed }, 'Asked the phone to resend messages for their media');
          if (env.BACKFILL_PAGES > 0) {
            const results = await backfill.backfillRole('job_source', {
              maxPages: env.BACKFILL_PAGES,
              pageSize: 50,
              waitMs: 30_000,
              pollMs: 500,
              pauseMs: 2_000,
            });
            for (const result of results) logger.info({ ...result }, 'Backfill finished');
          }
        } catch (error) {
          logger.error({ err: error }, 'Backfill failed');
        }
      })();
    }, 15_000);
  };

  const adapter = new BaileysAdapter({
    prisma,
    encryptionKey,
    logger,
    baileysLogLevel: env.BAILEYS_LOG_LEVEL,
    syncFullHistory: env.SYNC_FULL_HISTORY,
    sink: {
      onChats: (chats) => ingest.upsertChats(chats),
      onEvents: async (events, origin) => {
        const stats = await ingest.ingest(events, origin);
        if (stats.stored + stats.mediaAttached + stats.edited + stats.revoked + stats.duplicates > 0) {
          logger.info({ origin, ...stats }, 'Messages ingested');
        }
        if (stats.stored + stats.mediaAttached + stats.edited > 0) processing.schedule();
      },
      onConnected: afterFirstConnect,
    },
    onFatal: (reason, needsUser) => {
      logger.error(reason);
      // Exit code 3 tells scripts/run-gateway.cmd not to restart: a person has to act first.
      void shutdown(needsUser ? EXIT_NEEDS_USER : 1);
    },
  });

  const ocrEngine = env.OCR_ENABLED ? createTesseractEngine(process.cwd()) : undefined;
  const processing = new ProcessingService(
    new MediaService(prisma, adapter, { encryptionKey, mediaDir, maxBytes: env.MEDIA_MAX_MB * 1_048_576 }, logger),
    ocrEngine ? new OcrService(prisma, ocrEngine, mediaDir, logger) : undefined,
    new JobService(prisma, logger, events),
    logger,
  );

  const app = createApp({ prisma, whatsapp: adapter, apiKey: env.API_KEY, logger, mediaDir, events });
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
    processing.stop();
    await new Promise<void>((done) => server.close(() => { done(); }));
    await adapter.stop();
    await ocrEngine?.close();
    await prisma.$disconnect();
    process.exit(code);
  }

  process.on('SIGINT', () => void shutdown(0));
  process.on('SIGTERM', () => void shutdown(0));
  await adapter.start();
  processing.start(60_000);

  if (env.RETENTION_DAYS > 0) {
    const retention = new RetentionService(prisma, mediaDir, logger);
    const sweep = () => {
      retention.sweep(env.RETENTION_DAYS).catch((error: unknown) => {
        logger.error({ err: error }, 'Retention sweep failed');
      });
    };
    setTimeout(sweep, 60_000).unref();
    setInterval(sweep, 24 * 60 * 60_000).unref();
  }
}

const EXIT_NEEDS_USER = 3;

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
