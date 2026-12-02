import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { sendError } from '../lib/errors.js';
import { callerOf } from '../middleware/api-key.js';
import {
  createSourceBodySchema,
  idParamSchema,
  listSourcesQuerySchema,
  sourceCheckBodySchema,
  updateSourceBodySchema,
} from '../schemas/api.schema.js';
import type { SourceService } from '../services/source.service.js';

export function createSourceController(sources: SourceService, logger: Logger) {
  return {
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
        const body = updateSourceBodySchema.parse(req.body);
        res.json({ data: await sources.update(id, body) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    recordCheck: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        const { note } = sourceCheckBodySchema.parse(req.body);
        res.json({ data: await sources.recordCheck(id, note) });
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
