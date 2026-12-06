import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { readAgentGuide } from '../lib/agent-guide.js';
import { sendError } from '../lib/errors.js';

/** GET /api/guide: how an agent connects and what it should do, as Markdown in `data.guide`. */
export function createGuideController(logger: Logger) {
  return {
    get: async (_req: Request, res: Response): Promise<void> => {
      try {
        res.json({ data: { format: 'markdown', guide: await readAgentGuide() } });
      } catch (error) {
        sendError(res, error, logger);
      }
    },
  };
}
