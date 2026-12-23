import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { AppError, sendError } from '../lib/errors.js';
import { confirmPairingBodySchema, currentDeviceBodySchema, idParamSchema, startPairingBodySchema } from '../schemas/api.schema.js';
import type { PairingService } from '../services/pairing.service.js';

/**
 * Pairing needs a website: the request must carry an Origin, and the CORS check before it has already refused
 * any origin not in DASHBOARD_ORIGINS. Agents and scripts already have keys and never pair.
 */
function originOf(req: Request): string {
  const origin = req.get('origin');
  if (!origin) throw new AppError(400, 'VALIDATION_ERROR', 'Pairing is done from the dashboard website.');
  return origin;
}

export function createPairingController(pairing: PairingService | undefined, logger: Logger) {
  const service = (): PairingService => {
    if (!pairing) throw new AppError(503, 'FEATURE_UNAVAILABLE', 'Pairing browsers is not available on this gateway.');
    return pairing;
  };
  return {
    /** Open route. The code is shown in the gateway's own window, never in this response. */
    start: (req: Request, res: Response): void => {
      try {
        const origin = originOf(req);
        const { name } = startPairingBodySchema.parse(req.body);
        res.set('Cache-Control', 'no-store');
        res.status(201).json({ data: service().start(origin, name) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    /** Open route. Returns the browser's secret once; the gateway keeps only its hash. */
    confirm: async (req: Request, res: Response): Promise<void> => {
      try {
        const origin = originOf(req);
        const { pairingId, code } = confirmPairingBodySchema.parse(req.body);
        res.set('Cache-Control', 'no-store');
        res.status(201).json({ data: await service().confirm(pairingId, code, origin) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    /** Owner only (checked by the route). */
    list: async (_req: Request, res: Response): Promise<void> => {
      try {
        res.json({ data: { items: await service().list() } });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    /** A paired browser about itself; the owner key alone is no browser. */
    setCurrent: async (req: Request, res: Response): Promise<void> => {
      try {
        const { pushOn } = currentDeviceBodySchema.parse(req.body);
        const deviceId: unknown = res.locals.deviceId;
        if (typeof deviceId !== 'string') throw new AppError(400, 'VALIDATION_ERROR', 'Only a paired browser can set this.');
        await service().setPush(deviceId, pushOn);
        res.status(204).end();
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    /** Owner only (checked by the route). The browser stops working at once. */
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
