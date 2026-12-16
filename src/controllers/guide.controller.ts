import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { readAgentGuide, readSetupGuide } from '../lib/agent-guide.js';
import { sendError } from '../lib/errors.js';

/** The agent guides, as Markdown in `data.guide`. */
export function createGuideController(logger: Logger) {
  return {
    /** GET /api/guide: how an agent connects and what it should do. */
    get: async (_req: Request, res: Response): Promise<void> => {
      try {
        res.json({ data: { format: 'markdown', guide: await readAgentGuide() } });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    /** GET /api/setup-guide: how an agent sets the gateway up on a new computer, with the owner. */
    setup: async (_req: Request, res: Response): Promise<void> => {
      try {
        res.json({ data: { format: 'markdown', guide: await readSetupGuide() } });
      } catch (error) {
        sendError(res, error, logger);
      }
    },
  };
}
