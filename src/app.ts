import express, { type ErrorRequestHandler, type Express } from 'express';
import type { Logger } from 'pino';
import { createChatController } from './controllers/chat.controller.js';
import { createMessageController } from './controllers/message.controller.js';
import { createSessionController } from './controllers/session.controller.js';
import { AppError, sendError } from './lib/errors.js';
import type { PrismaClient } from './lib/prisma.js';
import { requireApiKey } from './middleware/api-key.js';
import { createRouter } from './routes/index.js';
import { createEventsController } from './controllers/events.controller.js';
import { createJobController } from './controllers/job.controller.js';
import { createInstructionsController } from './controllers/instructions.controller.js';
import { InstructionsService } from './services/instructions.service.js';
import type { GatewayEvents } from './lib/events.js';
import type { EmbeddingService } from './services/embedding.service.js';
import { ChatService } from './services/chat.service.js';
import { JobQueryService } from './services/job-query.service.js';
import { createSourceController } from './controllers/source.controller.js';
import { SourceService } from './services/source.service.js';
import { MessageService } from './services/message.service.js';
import { SessionService, type OptionalSources } from './services/session.service.js';
import type { WhatsappAdapter } from './whatsapp/whatsapp-adapter.js';

export interface AppDeps {
  prisma: PrismaClient;
  whatsapp: Pick<WhatsappAdapter, 'status' | 'logout'>;
  /** Telegram and email alerts, when turned on; reported by GET /api/health. */
  optionalSources?: OptionalSources;
  /** Owner key: the dashboard and scripts. */
  apiKey: string;
  /** Agent key: may read, and create or update jobs and sources, but not unlink, delete or change monitoring. */
  agentApiKey?: string | undefined;
  logger: Logger;
  /** Folder holding downloaded media files. */
  mediaDir: string;
  /** Live event bus for GET /api/events. */
  events: GatewayEvents;
  /** Meaning-based search; absent when the embeddings model is off or not downloaded. */
  search?: Pick<EmbeddingService, 'search'>;
}

/** The HTTP app without listen(), so tests can drive it directly. */
export function createApp({ prisma, whatsapp, optionalSources, apiKey, agentApiKey, logger, mediaDir, events, search }: AppDeps): Express {
  const app = express();
  app.disable('x-powered-by');

  const messages = new MessageService(prisma, mediaDir);
  const jobQueries = new JobQueryService(prisma, events);
  const router = createRouter({
    chats: createChatController(new ChatService(prisma), messages, logger),
    events: createEventsController(events, logger),
    instructions: createInstructionsController(new InstructionsService(prisma), logger),
    jobs: createJobController(jobQueries, logger),
    messages: createMessageController(messages, logger, search, jobQueries),
    session: createSessionController(new SessionService(prisma, whatsapp, optionalSources), logger),
    sources: createSourceController(new SourceService(prisma), logger),
  });

  // Auth runs before body parsing, so unauthenticated requests are rejected without reading the body.
  // 64 KB fits a full job listing an agent reports; nothing else sends large bodies.
  app.use('/api', requireApiKey({ owner: apiKey, agent: agentApiKey }), express.json({ limit: '64kb' }), router);

  app.use((_req, res) => {
    res.status(404).json({ message: 'Route not found.', code: 'NOT_FOUND' });
  });

  // Body parser failures (bad JSON, body too large) arrive here; everything else is handled in controllers.
  const handleUncaught: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
    const status = typeof error === 'object' && error !== null && 'status' in error ? error.status : undefined;
    if (status === 400 || status === 413) {
      sendError(res, new AppError(status, 'VALIDATION_ERROR', 'Request body must be valid JSON under 64 KB.'), logger);
      return;
    }
    sendError(res, error, logger);
  };
  app.use(handleUncaught);

  return app;
}
