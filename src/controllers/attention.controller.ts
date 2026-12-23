import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { sendError } from '../lib/errors.js';
import { attentionQuerySchema } from '../schemas/api.schema.js';
import type { AttentionService } from '../services/attention.service.js';

/** What needs the owner, for the desktop app's notifications. Owner only (checked by the router). */
export function createAttentionController(attention: AttentionService, logger: Logger) {
  return {
    get: async (req: Request, res: Response): Promise<void> => {
      try {
        const { since } = attentionQuerySchema.parse(req.query);
        res.json({ data: await attention.get(since ?? new Date()) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },
  };
}
