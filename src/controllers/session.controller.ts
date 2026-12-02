import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { sendError } from '../lib/errors.js';
import { logoutBodySchema } from '../schemas/api.schema.js';
import type { SessionService } from '../services/session.service.js';

export function createSessionController(session: SessionService, logger: Logger) {
  return {
    health: async (_req: Request, res: Response): Promise<void> => {
      try {
        res.json({ data: await session.health() });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    capabilities: (_req: Request, res: Response): void => {
      try {
        res.json({ data: session.capabilities() });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    logout: async (req: Request, res: Response): Promise<void> => {
      try {
        logoutBodySchema.parse(req.body);
        res.json({ data: await session.logout() });
      } catch (error) {
        sendError(res, error, logger);
      }
    },
  };
}
