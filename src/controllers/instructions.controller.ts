import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { sendError } from '../lib/errors.js';
import { platformParamSchema, updatePlatformInstructionsBodySchema } from '../schemas/api.schema.js';
import type { InstructionsService } from '../services/instructions.service.js';

export function createInstructionsController(instructions: InstructionsService, logger: Logger) {
  return {
    get: async (_req: Request, res: Response): Promise<void> => {
      try {
        res.json({ data: await instructions.get() });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    /** Owner key only (checked by the route). */
    setPlatform: async (req: Request, res: Response): Promise<void> => {
      try {
        const { platform } = platformParamSchema.parse(req.params);
        const body = updatePlatformInstructionsBodySchema.parse(req.body);
        res.json({ data: await instructions.setPlatform(platform, body.instructions, body.sendPolicy) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },
  };
}
