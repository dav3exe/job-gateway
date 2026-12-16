import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { sendError } from '../lib/errors.js';
import { retentionBodySchema, retentionPreviewQuerySchema } from '../schemas/api.schema.js';
import type { RetentionSettingsService } from '../services/retention-settings.service.js';

/** How long messages are kept. Owner only, every route (checked by the router). */
export function createRetentionController(retention: RetentionSettingsService, logger: Logger) {
  return {
    get: async (_req: Request, res: Response): Promise<void> => {
      try {
        res.json({ data: await retention.get() });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    preview: async (req: Request, res: Response): Promise<void> => {
      try {
        const { days } = retentionPreviewQuerySchema.parse(req.query);
        res.json({ data: await retention.preview(days) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    set: async (req: Request, res: Response): Promise<void> => {
      try {
        const { days } = retentionBodySchema.parse(req.body);
        res.json({ data: await retention.set(days) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    runNow: async (_req: Request, res: Response): Promise<void> => {
      try {
        res.json({ data: await retention.runNow() });
      } catch (error) {
        sendError(res, error, logger);
      }
    },
  };
}
