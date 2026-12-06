import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { AppError, sendError } from '../lib/errors.js';
import { createEmailAccountBodySchema, idParamSchema, updateEmailAccountBodySchema } from '../schemas/api.schema.js';
import type { EmailAccountService } from '../services/email-account.service.js';

/** Job alert inboxes. Every route is owner only (see routes/index.ts); the password is never returned. */
export function createEmailAccountController(accounts: EmailAccountService | undefined, logger: Logger) {
  const service = (): EmailAccountService => {
    if (!accounts) throw new AppError(503, 'FEATURE_UNAVAILABLE', 'Alert email inboxes are not available on this gateway.');
    return accounts;
  };

  return {
    list: async (_req: Request, res: Response): Promise<void> => {
      try {
        res.json({ data: await service().list() });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    get: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        res.json({ data: await service().get(id) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    create: async (req: Request, res: Response): Promise<void> => {
      try {
        const body = createEmailAccountBodySchema.parse(req.body);
        res.status(201).json({ data: await service().create(body) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    update: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        const body = updateEmailAccountBodySchema.parse(req.body);
        res.json({ data: await service().update(id, body) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    remove: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        await service().remove(id);
        res.status(204).end();
      } catch (error) {
        sendError(res, error, logger);
      }
    },
  };
}
