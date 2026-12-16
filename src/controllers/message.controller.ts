import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { AppError, sendError } from '../lib/errors.js';
import { idParamSchema, listMessagesQuerySchema, searchQuerySchema } from '../schemas/api.schema.js';
import type { EmbeddingService } from '../services/embedding.service.js';
import type { JobQueryService } from '../services/job-query.service.js';
import type { JobDto } from '../services/job-query.service.js';
import type { MessageDto, MessageService } from '../services/message.service.js';
import { setFileSafety } from '../lib/file-safety.js';
import { isSemanticSearchSupported } from '../lib/models.js';

/** One search result: a message, or a website or email job. */
type SearchItem = { score: number; message: MessageDto } | { score: number; job: JobDto };

export function createMessageController(
  messages: MessageService,
  logger: Logger,
  search?: Pick<EmbeddingService, 'search'>,
  jobs?: Pick<JobQueryService, 'byIds'>,
) {
  return {
    search: async (req: Request, res: Response): Promise<void> => {
      try {
        const query = searchQuerySchema.parse(req.query);
        if (!search && !isSemanticSearchSupported()) {
          // 501, not 503: no download or restart changes this on this computer.
          throw new AppError(
            501,
            'FEATURE_UNSUPPORTED',
            'Semantic search cannot run on this computer: its model runtime has no build for it. Finding messages by their words still works (GET /api/messages?q=...).',
          );
        }
        if (!search) {
          throw new AppError(503, 'FEATURE_UNAVAILABLE', 'Semantic search is off or its model is not downloaded (npm run models:download).');
        }
        const hits = await search.search(query.q, { limit: query.limit, ...(query.role ? { role: query.role } : {}), ...(query.platform ? { platform: query.platform } : {}) });
        // Messages and website or email jobs, ranked together; each item carries one of them.
        const messageHits = hits.filter((hit) => hit.kind === 'message');
        const jobHits = hits.filter((hit) => hit.kind === 'job');
        const [foundMessages, foundJobs] = await Promise.all([
          messages.byIds(messageHits.map((hit) => hit.id)),
          jobs ? jobs.byIds(jobHits.map((hit) => hit.id)) : Promise.resolve([]),
        ]);
        const messageById = new Map(foundMessages.map((message) => [message.id, message]));
        const jobById = new Map(foundJobs.map((job) => [job.id, job]));
        const items = hits.flatMap((hit): SearchItem[] => {
          const score = Number(hit.score.toFixed(4));
          if (hit.kind === 'message') {
            const message = messageById.get(hit.id);
            return message ? [{ score, message }] : [];
          }
          const job = jobById.get(hit.id);
          return job ? [{ score, job }] : [];
        });
        res.json({ data: { items } });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    list: async (req: Request, res: Response): Promise<void> => {
      try {
        const query = listMessagesQuerySchema.parse(req.query);
        res.json({ data: await messages.list(query) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    media: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        const file = await messages.mediaFile(id);
        res.type(file.mimetype);
        res.set('Cache-Control', 'no-store');
        setFileSafety(res, file.mimetype, file.fileName, req.query.download === '1');
        res.sendFile(file.path, (error) => {
          if (error && !res.headersSent) sendError(res, error, logger);
        });
      } catch (error) {
        sendError(res, error, logger);
      }
    },
  };
}
