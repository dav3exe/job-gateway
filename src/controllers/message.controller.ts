import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { AppError, sendError } from '../lib/errors.js';
import { idParamSchema, listMessagesQuerySchema, searchQuerySchema } from '../schemas/api.schema.js';
import type { EmbeddingService } from '../services/embedding.service.js';
import type { MessageService } from '../services/message.service.js';

export function createMessageController(
  messages: MessageService,
  logger: Logger,
  search?: Pick<EmbeddingService, 'search'>,
) {
  return {
    search: async (req: Request, res: Response): Promise<void> => {
      try {
        const query = searchQuerySchema.parse(req.query);
        if (!search) {
          throw new AppError(503, 'FEATURE_UNAVAILABLE', 'Semantic search is off or its model is not downloaded (npm run models:download).');
        }
        const hits = await search.search(query.q, { limit: query.limit, ...(query.role ? { role: query.role } : {}), ...(query.platform ? { platform: query.platform } : {}) });
        const found = await messages.byIds(hits.map((hit) => hit.messageId));
        const scores = new Map(hits.map((hit) => [hit.messageId, hit.score]));
        res.json({ data: { items: found.map((message) => ({ score: Number((scores.get(message.id) ?? 0).toFixed(4)), message })) } });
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
        res.sendFile(file.path, (error) => {
          if (error && !res.headersSent) sendError(res, error, logger);
        });
      } catch (error) {
        sendError(res, error, logger);
      }
    },
  };
}
