import { dirname, join } from 'node:path';
import express, { Router, type ErrorRequestHandler, type Express } from 'express';
import type { Logger } from 'pino';
import { createAccountLinkController } from './controllers/account-link.controller.js';
import { createWebsiteSyncController } from './controllers/website-sync.controller.js';
import { createChatController } from './controllers/chat.controller.js';
import { createMessageController } from './controllers/message.controller.js';
import { createSessionController } from './controllers/session.controller.js';
import { createNoticeController } from './controllers/notice.controller.js';
import { createSkillController } from './controllers/skill.controller.js';
import { NoticeService } from './services/notice.service.js';
import { SkillOfferService } from './services/skill-offer.service.js';
import { AppError, sendError } from './lib/errors.js';
import type { PrismaClient } from './lib/prisma.js';
import { requireAccountLink } from './middleware/account-link.js';
import { callerOf, requireApiKey } from './middleware/api-key.js';
import { dashboardCors, LOOPBACK_HOSTNAMES, requireLocalHost } from './middleware/local-access.js';
import { createRouter } from './routes/index.js';
import { createEventsController } from './controllers/events.controller.js';
import { createNoteController } from './controllers/note.controller.js';
import { createProfileController } from './controllers/profile.controller.js';
import { createReplyController } from './controllers/reply.controller.js';
import { createListingController } from './controllers/listing.controller.js';
import { createJobController } from './controllers/job.controller.js';
import { createInstructionsController } from './controllers/instructions.controller.js';
import { createGuideController } from './controllers/guide.controller.js';
import { createAttentionController } from './controllers/attention.controller.js';
import { createPairingController } from './controllers/pairing.controller.js';
import { createRetentionController } from './controllers/retention.controller.js';
import { AttentionService } from './services/attention.service.js';
import { RetentionService } from './services/retention.service.js';
import { RetentionSettingsService } from './services/retention-settings.service.js';
import { createFileLinkController } from './controllers/file-link.controller.js';
import { FileLinks } from './lib/file-links.js';
import type { AccountLinkService } from './services/account-link.service.js';
import type { WebsiteSyncService } from './services/website-sync.service.js';
import type { PairingService } from './services/pairing.service.js';
import { createDictationController } from './controllers/dictation.controller.js';
import { createEmailAccountController } from './controllers/email-account.controller.js';
import type { EmailAccountService } from './services/email-account.service.js';
import { InstructionsService } from './services/instructions.service.js';
import { AgentPresence } from './lib/agent-presence.js';
import type { GatewayEvents } from './lib/events.js';
import type { EmbeddingService } from './services/embedding.service.js';
import type { SpeechToText } from './services/transcription.service.js';
import { DictationQueueService } from './services/dictation-queue.service.js';
import { ChatService } from './services/chat.service.js';
import { JobQueryService } from './services/job-query.service.js';
import { DraftService } from './services/draft.service.js';
import { CaptureService } from './services/capture.service.js';
import { createSourceController } from './controllers/source.controller.js';
import { OnboardingService } from './services/onboarding.service.js';
import { ExpectedReplyService } from './services/expected-reply.service.js';
import { NoteService } from './services/note.service.js';
import { ProfileService } from './services/profile.service.js';
import { ReplyService } from './services/reply.service.js';
import { ListingService } from './services/listing.service.js';
import { SourceService } from './services/source.service.js';
import { SweepHelpService } from './services/sweep-help.service.js';
import { MessageService } from './services/message.service.js';
import { SessionService, type OptionalSources } from './services/session.service.js';
import type { ChatAppService } from './services/chat-app.service.js';
import type { PictureService } from './services/picture.service.js';
import type { WhatsappAdapter } from './whatsapp/whatsapp-adapter.js';

export interface AppDeps {
  prisma: PrismaClient;
  whatsapp: Pick<WhatsappAdapter, 'status' | 'logout' | 'pendingLinkCode'>;
  /** Telegram and email alerts, when turned on; reported by GET /api/health. */
  optionalSources?: OptionalSources;
  /** Owner key: the dashboard and scripts. */
  apiKey: string;
  /** Agent key: may read, and create or update jobs and sources, but not unlink, delete or change monitoring. */
  agentApiKey?: string | undefined;
  logger: Logger;
  /** Folder holding downloaded media files. */
  mediaDir: string;
  /** Screenshots of filled application forms; defaults to "applications" next to the media folder. */
  applicationsDir?: string;
  /** The owner's CVs and other documents; defaults to "profile" next to the media folder. */
  profileDir?: string;
  /** Live event bus for GET /api/events. */
  events: GatewayEvents;
  /** Meaning-based search; absent when the embeddings model is off or not downloaded. */
  search?: Pick<EmbeddingService, 'search'>;
  /** Local speech to text for dashboard dictation; absent when transcription is off or its model is missing. */
  speech?: SpeechToText;
  /** Job alert inboxes (owner only); without it those routes answer 503. */
  emailAccounts?: EmailAccountService;
  /** Saved chat pictures and site logos (owner only); without it those routes answer 404. */
  pictures?: Pick<PictureService, 'chatPicture' | 'siteLogo'>;
  /** Pausing and resuming WhatsApp and Telegram (owner only); without it those routes answer 503. */
  chatApps?: Pick<ChatAppService, 'pause' | 'resume' | 'pausedSince'>;
  /** Web origins allowed to call the API from a browser (the hosted dashboard). None by default. */
  dashboardOrigins?: readonly string[];
  /** Host names the API answers to. Defaults to the loopback names; null accepts any (ALLOW_REMOTE mode). */
  allowedHostnames?: readonly string[] | null;
  /** Pairing browsers for the hosted dashboard; without it the pairing routes answer 503 and only the keys work. */
  pairing?: PairingService;
  /** The website account the agent works for (the desktop app); without it no account is needed. */
  accountLink?: AccountLinkService;
  /** Absent when the gateway runs from its code: there is then no account to keep a copy in. */
  websiteSync?: WebsiteSyncService;
  /** Signs the short-lived file links; tests pass one with their own clock. */
  fileLinks?: FileLinks;
  /** How long messages are kept; the server passes the one its scheduler uses. Made here when absent (tests). */
  retention?: RetentionSettingsService;
}

/** The HTTP app without listen(), so tests can drive it directly. */
export function createApp({ prisma, whatsapp, optionalSources, apiKey, agentApiKey, logger, mediaDir, applicationsDir = join(dirname(mediaDir), 'applications'), profileDir = join(dirname(mediaDir), 'profile'), events, search, speech, emailAccounts, pictures, chatApps, dashboardOrigins = [], allowedHostnames = LOOPBACK_HOSTNAMES, pairing, accountLink, websiteSync, fileLinks = new FileLinks(), retention }: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');
  // Before anything else, the guides included: refuse rebound domains and websites that are not the dashboard.
  if (allowedHostnames !== null) app.use(requireLocalHost(allowedHostnames));
  app.use(dashboardCors(dashboardOrigins));

  const messages = new MessageService(prisma, mediaDir);
  const jobQueries = new JobQueryService(prisma, events);
  const captures = new CaptureService(prisma, jobQueries, applicationsDir, logger);
  const jobController = createJobController(jobQueries, new DraftService(prisma, jobQueries, events, captures), captures, logger);
  const expectedReplies = new ExpectedReplyService(prisma);
  const profile = new ProfileService(prisma, profileDir, logger);
  const notes = new NoteService(prisma);
  const presence = new AgentPresence();
  const pairingController = createPairingController(pairing, logger);
  const fileLinkController = createFileLinkController(fileLinks, logger);
  const chatController = createChatController(new ChatService(prisma), messages, logger, pictures);
  const messageController = createMessageController(messages, logger, search, jobQueries);
  const sourceController = createSourceController(new SourceService(prisma, events), new SweepHelpService(prisma), logger, pictures);
  const router = createRouter({
    accountLink: createAccountLinkController(accountLink, logger),
    attention: createAttentionController(new AttentionService(prisma, jobQueries), logger),
    chats: chatController,
    dictation: createDictationController(speech, new DictationQueueService(events), logger),
    emailAccounts: createEmailAccountController(emailAccounts, logger),
    events: createEventsController(events, logger, presence),
    instructions: createInstructionsController(new InstructionsService(prisma, profile, notes), logger),
    jobs: jobController,
    listings: createListingController(new ListingService(prisma, jobQueries), logger),
    notes: createNoteController(notes, logger),
    profile: createProfileController(profile, logger),
    replies: createReplyController(new ReplyService(prisma, jobQueries, expectedReplies), expectedReplies, logger),
    fileLinks: fileLinkController,
    messages: messageController,
    notices: createNoticeController(new NoticeService(prisma, events), logger),
    pairing: pairingController,
    retention: createRetentionController(
      retention ?? new RetentionSettingsService(prisma, new RetentionService(prisma, mediaDir, logger), 0, logger),
      logger,
    ),
    session: createSessionController(
      new SessionService(prisma, whatsapp, optionalSources, presence, chatApps),
      logger,
      new OnboardingService(prisma, whatsapp, presence, optionalSources?.telegram, profile),
      chatApps,
    ),
    skills: createSkillController(new SkillOfferService(prisma, events), logger),
    sources: sourceController,
    websiteSync: createWebsiteSyncController(websiteSync, logger),
  });

  // The agent guides are open without a key: they explain how to get one and hold no secrets or data.
  const guides = createGuideController(logger);
  app.get('/api/guide', guides.get);
  app.get('/api/setup-guide', guides.setup);

  // Pairing is open too: a browser has no secret until it pairs. Only DASHBOARD_ORIGINS get this far (CORS above),
  // and the code it needs is shown only on this computer.
  app.post('/api/pair/start', express.json({ limit: '4kb' }), pairingController.start);
  app.post('/api/pair/confirm', express.json({ limit: '4kb' }), pairingController.confirm);

  // Pictures and voice notes for <img> and <audio>, which cannot send a key: each needs a 60-second link for
  // that one file from POST /api/file-links (owner key or a paired browser).
  app.get('/api/files/message-media/:id', fileLinkController.requireLink('message-media'), messageController.media);
  app.get('/api/files/chat-picture/:id', fileLinkController.requireLink('chat-picture'), chatController.picture);
  app.get('/api/files/source-logo/:id', fileLinkController.requireLink('source-logo'), sourceController.logo);
  app.get('/api/files/application-capture/:id', fileLinkController.requireLink('application-capture'), jobController.captureFile);

  // Auth runs before body parsing, so unauthenticated requests are rejected without reading the body.
  // 64 KB fits a full job listing an agent reports. Dictation audio is read by its own route (raw, up to 3 MB).
  app.use('/api', requireApiKey({ owner: apiKey, agent: agentApiKey }, pairing), requireAccountLink(accountLink), noteAgentWork(presence), parseJson, router);

  app.use((_req, res) => {
    res.status(404).json({ message: 'Route not found.', code: 'NOT_FOUND' });
  });

  // Body parser failures (bad JSON, body too large) arrive here; everything else is handled in controllers.
  const handleUncaught: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
    const status = typeof error === 'object' && error !== null && 'status' in error ? error.status : undefined;
    if (status === 400 || status === 413) {
      const message =
        status === 413
          ? 'Request body is too large (64 KB for JSON, 1 MB for a skill offer, 3 MB for dictation audio, 5 MB for a screenshot, 10 MB for a profile document).'
          : 'Request body must be valid JSON.';
      sendError(res, new AppError(status, 'VALIDATION_ERROR', message), logger);
      return;
    }
    sendError(res, error, logger);
  };
  app.use(handleUncaught);

  return app;
}

const jsonBody = express.json({ limit: '64kb' });
/** A skill can be 300,000 bytes of text, more once written as JSON: only the owner's offer route reads that much. */
const skillOfferBody = express.json({ limit: '1mb' });
/** Up to 200 listing addresses of up to 1000 characters, with titles: a sweep's links or its passed-over listings. */
const sweepListBody = express.json({ limit: '512kb' });
/** The JSON body parser for each route: the skill offer route reads up to 1 MB, sweep lists 512 KB, every other one 64 KB. */
const parseJson = Router();
parseJson.post('/skills/offers', skillOfferBody);
// A long work history is more than 64 KB.
parseJson.patch('/profile', sweepListBody);
parseJson.post(['/sources/:id/checks', '/sources/:id/seen'], sweepListBody);
parseJson.use(jsonBody);

/**
 * The dashboard shows an agent as working while it makes calls with the agent key. The event stream (that is
 * listening, counted on its own) and the watcher's start-up checks (marked with WATCHER_HEADER) do not count.
 */
export const WATCHER_HEADER = 'x-job-gateway-watcher';
function noteAgentWork(presence: AgentPresence): express.RequestHandler {
  return (req, res, next) => {
    if (callerOf(res) === 'agent' && req.path !== '/events' && !req.get(WATCHER_HEADER)) presence.noteActivity();
    next();
  };
}
