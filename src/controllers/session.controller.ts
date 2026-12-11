import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { AppError, sendError } from '../lib/errors.js';
import { chatAppParamSchema, logoutBodySchema } from '../schemas/api.schema.js';
import type { ChatAppService } from '../services/chat-app.service.js';
import type { OnboardingService } from '../services/onboarding.service.js';
import type { SessionService } from '../services/session.service.js';

export function createSessionController(
  session: SessionService,
  logger: Logger,
  onboarding?: OnboardingService,
  chatApps?: Pick<ChatAppService, 'pause' | 'resume'>,
) {
  const noChatApps = () => new AppError(503, 'FEATURE_UNAVAILABLE', 'Pausing chat apps is not available on this gateway.');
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

    /** POST /api/session/<app>/pause: stop reading WhatsApp or Telegram; the device or login stays. */
    pause: async (req: Request, res: Response): Promise<void> => {
      try {
        const { app } = chatAppParamSchema.parse(req.params);
        if (!chatApps) throw noChatApps();
        res.json({ data: await chatApps.pause(app) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    /** POST /api/session/<app>/resume: read it again and catch up on what arrived meanwhile. */
    resume: async (req: Request, res: Response): Promise<void> => {
      try {
        const { app } = chatAppParamSchema.parse(req.params);
        if (!chatApps) throw noChatApps();
        res.json({ data: await chatApps.resume(app) });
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
