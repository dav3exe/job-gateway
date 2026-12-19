import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { sendError } from '../lib/errors.js';
import { callerOf } from '../middleware/api-key.js';
import { dismissListingsBodySchema, idParamSchema, listListingsQuerySchema, reportListingBodySchema } from '../schemas/api.schema.js';
import type { ListingService } from '../services/listing.service.js';

/** Listings the gateway read from job sites' feeds (W1). Both keys: judging them is the agent's work. */
export function createListingController(listings: ListingService, logger: Logger) {
  return {
    list: async (req: Request, res: Response): Promise<void> => {
      try {
        res.json({ data: await listings.list(listListingsQuerySchema.parse(req.query)) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    get: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        res.json({ data: await listings.get(id) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    report: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        const body = reportListingBodySchema.parse(req.body ?? {});
        const { job, created } = await listings.report(id, body, callerOf(res));
        res.status(created ? 201 : 200).json({ data: job });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    dismiss: async (req: Request, res: Response): Promise<void> => {
      try {
        res.json({ data: await listings.dismiss(dismissListingsBodySchema.parse(req.body)) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },
  };
}
