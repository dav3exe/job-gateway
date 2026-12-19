import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { AppError, sendError } from '../lib/errors.js';
import { callerOf } from '../middleware/api-key.js';
import {
  createSourceBodySchema,
  idParamSchema,
  listSourcesQuerySchema,
  checkListingUrlsBodySchema,
  gatewaySourceCheckBodySchema,
  readPageQuerySchema,
  gatewayUpdateSourceBodySchema,
} from '../schemas/api.schema.js';
import type { PictureService } from '../services/picture.service.js';
import type { SourceService } from '../services/source.service.js';
import type { SweepHelpService } from '../services/sweep-help.service.js';
import { sendPicture } from './picture-response.js';

export function createSourceController(sources: SourceService, help: SweepHelpService, logger: Logger, pictures?: Pick<PictureService, 'siteLogo'>) {
  return {
    /** Owner only. 404 when the site has no saved logo. */
    logo: async (req: Request, res: Response): Promise<void> => {
      const parsed = idParamSchema.safeParse(req.params);
      await sendPicture(res, parsed.success && pictures ? () => pictures.siteLogo(parsed.data.id) : undefined, logger);
    },

    list: async (req: Request, res: Response): Promise<void> => {
      try {
        const query = listSourcesQuerySchema.parse(req.query);
        res.json({ data: await sources.list(query) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    get: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        res.json({ data: await sources.get(id) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    create: async (req: Request, res: Response): Promise<void> => {
      try {
        const body = createSourceBodySchema.parse(req.body);
        res.status(201).json({ data: await sources.create(body, callerOf(res)) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    update: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        const body = gatewayUpdateSourceBodySchema.parse(req.body);
        // Agents may rename, describe or switch a source, but the instructions they follow, and how it is read, are the owner's.
        const ownerOnly = [body.instructions, body.sendPolicy, body.sweepEveryHours, body.gatewayHelp];
        if (ownerOnly.some((value) => value !== undefined) && callerOf(res) !== 'owner') {
          throw new AppError(403, 'FORBIDDEN', 'Only the owner key can change instructions, the send setting, the sweep interval or who reads the site.');
        }
        res.json({ data: await sources.update(id, body) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    recordCheck: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        const { note, needsOwner, route, passedOver } = gatewaySourceCheckBodySchema.parse(req.body);
        // On a site the owner set to "Your agent only" the gateway keeps no listings for it, but still counts them.
        if (passedOver && passedOver.length > 0 && (await sources.gatewayHelps(id))) await help.recordPassedOver(id, passedOver);
        res.json({ data: await sources.recordCheck(id, note, needsOwner, new Date(), route, passedOver?.length) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    checkUrls: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        const { urls } = checkListingUrlsBodySchema.parse(req.body);
        res.json({ data: await help.checkUrls(id, urls) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    readPage: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        const { url } = readPageQuerySchema.parse(req.query);
        res.json({ data: await help.readPage(id, url) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    sweepNow: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        res.json({ data: await sources.requestSweep(id) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    sweepSummary: async (_req: Request, res: Response): Promise<void> => {
      try {
        res.json({ data: await sources.sweepSummary() });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    remove: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        await sources.remove(id);
        res.status(204).end();
      } catch (error) {
        sendError(res, error, logger);
      }
    },
  };
}
