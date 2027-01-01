import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { z } from 'zod';
import { createApp } from './app.js';
import { LOOPBACK_HOSTNAMES } from './middleware/local-access.js';
import { loadEnv } from './config/env.js';
import { GatewayEvents } from './lib/events.js';
import { createLogger } from './lib/logger.js';
import { sealMediaRef } from './lib/media-ref.js';
import { createPrismaClient, useWriteAheadLog } from './lib/prisma.js';
import { AccountLinkService } from './services/account-link.service.js';
import { DailyCountsService } from './services/daily-counts.service.js';
import { DraftService } from './services/draft.service.js';
import { InstructionsService } from './services/instructions.service.js';
import { WebsiteSyncService } from './services/website-sync.service.js';
import { PairingService } from './services/pairing.service.js';
import { desktopPort, onDesktopStop, type DesktopMessage } from './lib/desktop-port.js';
import { BackfillService } from './services/backfill.service.js';
import { mediaRouter } from './lib/media-router.js';
import { TelegramAdapter } from './telegram/telegram-adapter.js';
import { EmailReplyService } from './email/email-reply.service.js';
import { ExpectedReplyService } from './services/expected-reply.service.js';
import { EmailAlertService } from './email/email-alert.service.js';
import { EmailAccountService } from './services/email-account.service.js';
import { JobQueryService } from './services/job-query.service.js';
import { IngestService } from './services/ingest.service.js';
import { JobService } from './services/job.service.js';
import { MediaService } from './services/media.service.js';
import { createTesseractEngine, OcrService } from './services/ocr.service.js';
import { configureModels, isModelDownloaded, isSemanticSearchSupported, isSpeechModelDownloaded, MODELS, SPEECH_MODELS } from './lib/models.js';
import { loadSherpaSpeech } from './lib/sherpa-speech.js';
import type { MediaKind } from './schemas/normalized-event.schema.js';
import { createMiniLmEmbedder, EmbeddingService } from './services/embedding.service.js';
import { ProcessingService } from './services/processing.service.js';
import { createSpeechTranscriber, TranscriptionService } from './services/transcription.service.js';
import { RetentionService } from './services/retention.service.js';
import { RetentionSettingsService } from './services/retention-settings.service.js';
import { CaptureService, removeOrphanScreenshots } from './services/capture.service.js';
import { CollectService } from './services/collect.service.js';
import { NoticeService } from './services/notice.service.js';
import { SourceService } from './services/source.service.js';
import { PictureService } from './services/picture.service.js';
import { fetchSiteLogo, PICTURE_MAX_BYTES } from './lib/site-logo.js';
import { isTelegramJid } from './telegram/normalize.js';
import { wantsSweep } from './lib/sweep.js';
import { BaileysAdapter } from './whatsapp/baileys-adapter.js';
import { DisabledWhatsappAdapter } from './whatsapp/disabled-adapter.js';
import { ChatAppService } from './services/chat-app.service.js';
import { gatewayId } from './models/gateway-identity.model.js';

const seedFileSchema = z.object({ selfJids: z.array(z.string().min(1)).min(1) });

async function main(): Promise<void> {
  const env = loadEnv();
  assertSafeHost(env.HOST, env.ALLOW_REMOTE);
  const logger = createLogger(env.LOG_LEVEL, env.LOG_FORMAT);
  const prisma = createPrismaClient(env.DATABASE_URL);
  await useWriteAheadLog(prisma);
  const encryptionKey = Buffer.from(env.AUTH_ENCRYPTION_KEY, 'base64');
  const mediaDir = resolve(env.MEDIA_DIR);
  const events = new GatewayEvents();

  // Local models: only used if enabled and already downloaded (npm run models:download). Never fetched at runtime.
  const root = process.cwd();
  configureModels(root, false);
  const transcriptionOn = env.TRANSCRIPTION_ENABLED && isSpeechModelDownloaded(root, SPEECH_MODELS.parakeet) && isSpeechModelDownloaded(root, SPEECH_MODELS.language);
  const searchSupported = isSemanticSearchSupported();
  const searchOn = env.SEMANTIC_SEARCH_ENABLED && searchSupported && isModelDownloaded(root, MODELS.embeddings);
  if (env.TRANSCRIPTION_ENABLED && !transcriptionOn) logger.warn('Transcription is on but the speech models (Parakeet and the language check) are missing; run npm run models:download');
  if (env.SEMANTIC_SEARCH_ENABLED && !searchSupported) {
    logger.warn({ platform: process.platform, arch: process.arch }, 'Semantic search is off: its model runtime (onnxruntime-node) has no build for this computer');
  } else if (env.SEMANTIC_SEARCH_ENABLED && !searchOn) {
    logger.warn('Semantic search is on but the model is missing; run npm run models:download');
  }

  const ingest = new IngestService(
    prisma,
    { targetGroupName: env.TARGET_GROUP_NAME, selfMarker: env.SELF_MARKER },
    logger,
    {
      sealMediaRef: (ref) => sealMediaRef(ref, encryptionKey),
      events,
      downloadKinds: new Set<MediaKind>(transcriptionOn ? ['image', 'document', 'audio'] : ['image', 'document']),
    },
  );

  if (transcriptionOn) {
    // Voice notes stored while transcription was off kept their download key; queue them now.
    const queued = await prisma.message.updateMany({
      where: { type: 'audio', mediaStatus: 'skipped', mediaHandle: { not: null } },
      data: { mediaStatus: 'pending' },
    });
    if (queued.count > 0) logger.info({ voiceNotes: queued.count }, 'Queued voice notes for transcription');
  }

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

  // WhatsApp and Telegram deliver into the same pipeline.
  const sink = {
    onChats: (chats: Parameters<typeof ingest.upsertChats>[0]) => ingest.upsertChats(chats),
    onOwnNumber: (jids: string[]) => ingest.setOwnNumber(jids),
    onEvents: async (events: Parameters<typeof ingest.ingest>[0], origin: Parameters<typeof ingest.ingest>[1]) => {
      const stats = await ingest.ingest(events, origin);
      if (stats.stored + stats.mediaAttached + stats.edited + stats.revoked + stats.duplicates > 0) {
        logger.info({ origin, ...stats }, 'Messages ingested');
      }
      if (stats.stored + stats.mediaAttached + stats.edited > 0) processing.schedule();
    },
  };

  if (env.TELEGRAM_ENABLED && (!env.TELEGRAM_API_ID || !env.TELEGRAM_API_HASH)) {
    throw new Error('TELEGRAM_ENABLED is true but TELEGRAM_API_ID or TELEGRAM_API_HASH is missing. See .env.example.');
  }
  const telegram =
    env.TELEGRAM_ENABLED && env.TELEGRAM_API_ID && env.TELEGRAM_API_HASH
      ? new TelegramAdapter({ prisma, encryptionKey, credentials: { apiId: env.TELEGRAM_API_ID, apiHash: env.TELEGRAM_API_HASH }, sink, logger })
      : undefined;

  // WhatsApp is optional: with WHATSAPP_ENABLED=false nothing connects and no QR code is asked for.
  const adapter = env.WHATSAPP_ENABLED
    ? new BaileysAdapter({
        prisma,
        encryptionKey,
        logger,
        baileysLogLevel: env.BAILEYS_LOG_LEVEL,
        syncFullHistory: env.SYNC_FULL_HISTORY,
        sink: { ...sink, onConnected: afterFirstConnect },
        onFatal: (reason, needsUser) => {
          logger.error(reason);
          // Exit code 3 tells scripts/run-gateway.cmd not to restart: a person has to act first.
          void shutdown(needsUser ? EXIT_NEEDS_USER : 1);
        },
      })
    : new DisabledWhatsappAdapter();

  const ocrEngine = env.OCR_ENABLED ? createTesseractEngine(root) : undefined;
  const transcriber = transcriptionOn ? createSpeechTranscriber(() => loadSherpaSpeech(root), logger) : undefined;
  const embedder = searchOn ? createMiniLmEmbedder() : undefined;
  const embeddings = embedder ? new EmbeddingService(prisma, embedder, logger) : undefined;
  const processing = new ProcessingService(
    {
      media: new MediaService(
        prisma,
        mediaRouter(adapter, telegram),
        {
          encryptionKey,
          mediaDir,
          maxBytes: env.MEDIA_MAX_MB * 1_048_576,
          // Files of a turned-off or paused app wait for it, instead of failing.
          canDownload: () => ({ whatsapp: env.WHATSAPP_ENABLED && adapter.status() !== 'paused', telegram: telegram?.status() !== 'paused' }),
        },
        logger,
      ),
      ...(ocrEngine ? { ocr: new OcrService(prisma, ocrEngine, mediaDir, logger) } : {}),
      ...(transcriber ? { transcription: new TranscriptionService(prisma, transcriber, mediaDir, logger) } : {}),
      ...(embeddings ? { embeddings } : {}),
      jobs: new JobService(prisma, logger, events),
    },
    logger,
  );

  // Emptying EMAIL_IMAP_USER and EMAIL_IMAP_PASSWORD after the inbox was copied is expected (see .env.example).
  if (env.EMAIL_ALERTS_ENABLED && (!env.EMAIL_IMAP_USER || !env.EMAIL_IMAP_PASSWORD)) {
    logger.warn('EMAIL_ALERTS_ENABLED is true but EMAIL_IMAP_USER or EMAIL_IMAP_PASSWORD is empty, so no inbox is copied from .env. Manage inboxes on the Sources page.');
  }
  // Job alert inboxes live in the database (added on the dashboard's Sources page). The one in .env, if
  // any, is copied in once with its read position; after that the dashboard is where it is changed.
  const alerts = new EmailAlertService(prisma, new JobQueryService(prisma, events), encryptionKey, logger);
  const replies = new EmailReplyService(prisma, new ExpectedReplyService(prisma), encryptionKey, logger, events);
  const emailAccounts = new EmailAccountService(prisma, {
    encryptionKey,
    defaultSenders: env.EMAIL_ALERT_SENDERS,
    onChange: (id) => {
      alerts.checkSoon(id);
    },
    onRepliesChange: (id) => {
      replies.checkSoon(id);
    },
  });
  if (env.EMAIL_ALERTS_ENABLED) {
    await emailAccounts.importFromEnv(
      { host: env.EMAIL_IMAP_HOST, port: env.EMAIL_IMAP_PORT, user: env.EMAIL_IMAP_USER, password: env.EMAIL_IMAP_PASSWORD, senders: env.EMAIL_ALERT_SENDERS },
      logger,
    );
  }

  // Chat pictures and site logos live next to the media folder (data/pictures by default), git-ignored with data/.
  const pictures = new PictureService(
    prisma,
    {
      chatPicture: async (chat) => {
        if (!isTelegramJid(chat.jid)) return adapter.fetchChatPicture(chat, PICTURE_MAX_BYTES);
        if (!telegram) throw new Error('Telegram is not enabled.');
        const picture = await telegram.fetchChatPicture(chat.jid);
        return picture && picture.length <= PICTURE_MAX_BYTES ? picture : null;
      },
      siteLogo: (url) => fetchSiteLogo(url),
    },
    { dir: join(dirname(mediaDir), 'pictures'), logger },
  );

  // The owner can pause reading WhatsApp or Telegram on the dashboard; a pause survives a restart.
  // Pairing codes go to the desktop app's window when it runs the gateway, else to this terminal; never to the log or the API.
  const desktop = desktopPort();
  const toDesktop = (message: DesktopMessage) => desktop?.postMessage(message);
  // Made once and kept, so GET /api/health can report it without writing.
  await gatewayId(prisma);
  const pairing = new PairingService(prisma, logger, {
    showCode: ({ code, origin, name, expiresAt }) => {
      if (desktop) {
        toDesktop({ type: 'pairing-code', code, origin, name, expiresAt: expiresAt.toISOString() });
        return;
      }
      console.log(`\n  Pairing code for ${name} on ${origin}: ${code.slice(0, 3)} ${code.slice(3)}  (until ${expiresAt.toLocaleTimeString()})\n  Type it only into a page you opened yourself.\n`);
    },
    clearCode: () => {
      toDesktop({ type: 'pairing-ended' });
    },
  });

  // The agent waits for the owner to sign in on the website, where the desktop app asks for that (ACCOUNT_LINK_URL).
  const accountLink = env.ACCOUNT_LINK_URL ? new AccountLinkService(prisma, logger, { websiteUrl: env.ACCOUNT_LINK_URL }) : undefined;
  await accountLink?.init();

  // The copy of website jobs in the owner's account, for their phone. What they approve there goes through the same
  // services as on the dashboard, with the same events, so it wakes the agent's watcher.
  const websiteJobs = new JobQueryService(prisma, events);
  const applicationsDir = join(dirname(mediaDir), 'applications');
  const websiteForms = new CaptureService(prisma, websiteJobs, applicationsDir, logger);
  const websiteSync = env.ACCOUNT_LINK_URL
    ? new WebsiteSyncService(
        prisma,
        {
          jobs: websiteJobs,
          drafts: new DraftService(prisma, websiteJobs, events, websiteForms),
          captures: websiteForms,
          sources: new SourceService(prisma, events),
          instructions: new InstructionsService(prisma),
        },
        logger,
        { websiteUrl: env.ACCOUNT_LINK_URL, encryptionKey },
      )
    : undefined;

  const chatApps = new ChatAppService(prisma, { ...(env.WHATSAPP_ENABLED ? { whatsapp: adapter } : {}), telegram }, logger);

  // How long messages are kept: chosen on the dashboard; RETENTION_DAYS only until the owner chooses.
  const retention = new RetentionSettingsService(prisma, new RetentionService(prisma, mediaDir, logger), env.RETENTION_DAYS, logger);
  await retention.init();

  const app = createApp({
    retention,
    prisma,
    pictures,
    chatApps,
    whatsapp: adapter,
    optionalSources: { ...(telegram ? { telegram } : {}), emailAlerts: alerts },
    emailAccounts,
    apiKey: env.API_KEY,
    agentApiKey: env.AGENT_API_KEY,
    logger,
    mediaDir,
    applicationsDir: join(dirname(mediaDir), 'applications'),
    events,
    ...(embeddings ? { search: embeddings } : {}),
    ...(transcriber ? { speech: transcriber } : {}),
    dashboardOrigins: env.DASHBOARD_ORIGINS,
    pairing,
    ...(accountLink ? { accountLink } : {}),
    ...(websiteSync ? { websiteSync } : {}),
    // With ALLOW_REMOTE other devices use this machine's network name, which cannot be known here.
    allowedHostnames: env.ALLOW_REMOTE ? null : LOOPBACK_HOSTNAMES,
  });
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
    const processingStopped = processing.stop();
    const closed = new Promise<void>((done) => server.close(() => { done(); }));
    // Open event streams (SSE) never end on their own, so close them or the server waits for ever.
    server.closeAllConnections();
    await closed;
    await adapter.stop();
    await telegram?.stop();
    await ocrEngine?.close();
    await processingStopped;
    await transcriber?.close();
    await embedder?.close();
    await prisma.$disconnect();
    process.exit(code);
  }

  process.on('SIGINT', () => void shutdown(0));
  process.on('SIGTERM', () => void shutdown(0));
  // Windows: Ctrl+Break in a console, and the desktop app's stop message (it cannot send SIGTERM there).
  process.on('SIGBREAK', () => void shutdown(0));
  onDesktopStop(() => void shutdown(0));
  const paused = await chatApps.pausedSince();
  if (paused.whatsapp && env.WHATSAPP_ENABLED) await adapter.pause();
  else await adapter.start();
  if (paused.telegram && telegram) {
    await telegram.pause();
  } else {
    // A Telegram failure must not take WhatsApp down with it.
    await telegram?.start().catch((error: unknown) => {
      logger.error({ err: error }, 'Telegram could not start');
    });
  }
  processing.start(60_000);

  // One line saying what this run is watching, so the terminal answers "is it reading my chats?" at a glance.
  const [watchedTotal, watchedTelegram, inboxesOn] = await Promise.all([
    prisma.chat.count({ where: { monitored: true } }),
    prisma.chat.count({ where: { monitored: true, jid: { startsWith: 'tg:' } } }),
    prisma.emailAccount.count({ where: { enabled: true } }),
  ]);
  logger.info(
    {
      whatsapp: env.WHATSAPP_ENABLED ? adapter.status() : 'off',
      whatsappChats: watchedTotal - watchedTelegram,
      telegramChats: watchedTelegram,
      telegram: telegram ? telegram.status() : 'off',
      alertEmails: inboxesOn > 0 ? `${String(inboxesOn)} inbox${inboxesOn === 1 ? '' : 'es'}, every ${String(env.EMAIL_CHECK_MINUTES)} min` : 'no inboxes',
      dashboardApi: `http://${env.HOST}:${String(env.PORT)}`,
    },
    'Watching',
  );

  // Every inbox that is on, each EMAIL_CHECK_MINUTES. With none it only reads the (empty) list.
  const checkEmail = () => {
    alerts
      .checkAll()
      .catch((error: unknown) => {
        logger.error({ err: error }, 'Job alert email check failed');
      })
      // After the alerts, so one inbox is never opened twice at once.
      .then(() => replies.checkAll())
      .catch((error: unknown) => {
        logger.error({ err: error }, 'The check for replies failed');
      });
  };
  checkEmail();
  const emailTimer = setInterval(checkEmail, env.EMAIL_CHECK_MINUTES * 60_000);
  emailTimer.unref();

  // Website sweeps: once a minute. First the gateway reads the due sites that have a jobs feed (W1), and only new
  // listings wake the agent. Then listeners (the agent's watcher) hear of each other site that has fallen due,
  // once per due time and state, so a due site wakes the agent once and again if it goes overdue. A site whose
  // feed could not be read is one of those for this round.
  const sweeps = new SourceService(prisma, events);
  const collect = new CollectService(prisma, logger, events);
  const announced = new Set<string>();
  let sweeping = false;
  const checkSweeps = () => {
    // A slow feed can take longer than a minute: never two rounds at once.
    if (sweeping) return;
    sweeping = true;
    collect
      .collectDue()
      .then(() => sweeps.sweepStates())
      .then((sources) => {
        for (const source of sources) {
          if (!wantsSweep(source.sweep.state) || source.sweptBy === 'gateway') continue;
          const key = `${source.id}|${source.sweep.nextDueAt ?? ''}|${source.sweep.state}`;
          if (announced.has(key)) continue;
          announced.add(key);
          sweeps.announce(source);
        }
      })
      .catch((error: unknown) => {
        logger.error({ err: error }, 'Sweep check failed');
      })
      .finally(() => {
        sweeping = false;
      });
  };
  setTimeout(checkSweeps, 10_000).unref();
  setInterval(checkSweeps, 60_000).unref();

  // Pictures: only what is due (new watched chats and sites, then about daily or weekly), so this is cheap.
  const refreshPictures = () => {
    pictures.refreshDue().catch((error: unknown) => {
      logger.error({ err: error }, 'Picture refresh failed');
    });
  };
  setTimeout(refreshPictures, 2 * 60_000).unref();
  setInterval(refreshPictures, 15 * 60_000).unref();

  // The account link is renewed about once a day; the hourly check only asks the website when that is due.
  const renewLink = () => void accountLink?.renewIfDue();
  setTimeout(renewLink, 60_000).unref();
  setInterval(renewLink, 60 * 60_000).unref();

  // Three numbers for the owner's daily email, about twice a day. The check itself asks nobody anything.
  if (accountLink) {
    const dailyCounts = new DailyCountsService(new JobQueryService(prisma), logger, { websiteUrl: env.ACCOUNT_LINK_URL, link: () => accountLink.current() });
    const tellCounts = () => void dailyCounts.tick();
    setTimeout(tellCounts, 90_000).unref();
    setInterval(tellCounts, 10 * 60_000).unref();
  }

  // Notices from the Job Gateway team: soon after the start, then every half hour, as often as the website's copy changes.
  if (env.NOTICES_URL) {
    const notices = new NoticeService(prisma, events);
    const readNotices = () => {
      notices.refresh(env.NOTICES_URL, logger).catch((error: unknown) => {
        logger.error({ err: error }, 'Saving the notices failed');
      });
    };
    setTimeout(readNotices, 5_000).unref();
    setInterval(readNotices, 30 * 60_000).unref();
  }

  // Website jobs sync about twice a day. The check each minute reads this computer's database, and asks the website
  // only every few minutes while a draft waits for the owner, else once an hour.
  const syncWebsites = () => void websiteSync?.tick();
  // Soon after the start: an agent may have worked on the copy while this computer was off, and the one here should know.
  setTimeout(syncWebsites, 2_000).unref();
  setInterval(syncWebsites, 60_000).unref();

  // Old messages: an hourly check runs the clean-up when it is due (about daily), with the owner's current setting.
  // Screenshots of application forms whose job has gone (with its chat or message): checked with the messages.
  const tidyApplications = () => {
    removeOrphanScreenshots(prisma, applicationsDir, logger).catch((error: unknown) => {
      logger.error({ err: error }, 'Application screenshot clean-up failed');
    });
  };
  tidyApplications();
  setInterval(tidyApplications, 60 * 60_000).unref();

  const sweepMessages = () => void retention.sweepIfDue();
  setTimeout(sweepMessages, 60_000).unref();
  setInterval(sweepMessages, 60 * 60_000).unref();
}

const EXIT_NEEDS_USER = 3;

/** Refuses to expose the API beyond this machine unless ALLOW_REMOTE=true was set on purpose. */
function assertSafeHost(host: string, allowRemote: boolean): void {
  if (!LOOPBACK_HOSTNAMES.includes(host) && !allowRemote) {
    throw new Error(`HOST=${host} would expose the API to other devices. Use 127.0.0.1, or set ALLOW_REMOTE=true deliberately.`);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
