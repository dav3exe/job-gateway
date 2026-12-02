import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { sendError } from '../lib/errors.js';
import { idParamSchema, listJobsQuerySchema, updateJobBodySchema } from '../schemas/api.schema.js';
import type { JobQueryService } from '../services/job-query.service.js';

export function createJobController(jobs: JobQueryService, logger: Logger) {
  return {
    list: async (req: Request, res: Response): Promise<void> => {
      try {
        const query = listJobsQuerySchema.parse(req.query);
        res.json({ data: await jobs.list(query) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    summary: async (_req: Request, res: Response): Promise<void> => {
      try {
        res.json({ data: await jobs.summary() });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    get: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        res.json({ data: await jobs.get(id) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    update: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        const body = updateJobBodySchema.parse(req.body);
        res.json({ data: await jobs.update(id, body) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },
  };
}
