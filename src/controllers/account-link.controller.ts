import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { AppError, sendError } from '../lib/errors.js';
import { accountLinkBodySchema } from '../schemas/api.schema.js';
import { NO_ACCOUNT_NEEDED, type AccountLinkService } from '../services/account-link.service.js';

export function createAccountLinkController(link: AccountLinkService | undefined, logger: Logger) {
  return {
    /** Owner only (checked by the route). Never returns the token. */
    get: (_req: Request, res: Response): void => {
      res.json({ data: link?.state() ?? NO_ACCOUNT_NEEDED });
    },

    /** Owner only (checked by the route): the owner's signed-in browser brings the website's token. */
    set: async (req: Request, res: Response): Promise<void> => {
      try {
        const { token } = accountLinkBodySchema.parse(req.body);
        if (!link) throw new AppError(503, 'FEATURE_UNAVAILABLE', 'This gateway runs from its code and needs no account.');
        res.json({ data: await link.set(token) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },
  };
}
