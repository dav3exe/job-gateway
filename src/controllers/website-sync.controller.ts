import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { AppError, sendError } from '../lib/errors.js';
import { websiteSyncBodySchema } from '../schemas/api.schema.js';
import { NO_SYNC, type WebsiteSyncService } from '../services/website-sync.service.js';

/** Owner only (checked by the routes): the copy of website jobs in the owner's account. Never returns the key. */
export function createWebsiteSyncController(sync: WebsiteSyncService | undefined, logger: Logger) {
  return {
    get: async (_req: Request, res: Response): Promise<void> => {
      try {
        res.json({ data: (await sync?.state()) ?? NO_SYNC });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    /** The owner's signed-in browser brings the website's key, which starts the first sync. */
    start: async (req: Request, res: Response): Promise<void> => {
      try {
        const { key } = websiteSyncBodySchema.parse(req.body);
        if (!sync) throw new AppError(503, 'FEATURE_UNAVAILABLE', 'This gateway runs from its code and has no account to keep a copy in.');
        res.json({ data: await sync.start(key) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    stop: async (_req: Request, res: Response): Promise<void> => {
      try {
        await sync?.stop();
        res.status(204).end();
      } catch (error) {
        sendError(res, error, logger);
      }
    },
  };
}
