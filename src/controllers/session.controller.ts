import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { sendError } from '../lib/errors.js';
import { logoutBodySchema } from '../schemas/api.schema.js';
import type { OnboardingService } from '../services/onboarding.service.js';
import type { SessionService } from '../services/session.service.js';

export function createSessionController(session: SessionService, logger: Logger, onboarding?: OnboardingService) {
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

    /** The QR code links a WhatsApp account, so it is never cached anywhere. */
    linkCode: (_req: Request, res: Response): void => {
      try {
        res.set('Cache-Control', 'no-store');
        res.json({ data: session.linkCode() });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    onboarding: async (_req: Request, res: Response): Promise<void> => {
      try {
        if (!onboarding) throw new Error('Onboarding status is not available.');
        res.json({ data: await onboarding.status() });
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
