import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { sendError } from '../lib/errors.js';
import { callerOf } from '../middleware/api-key.js';
import { idParamSchema, reportReplyBodySchema, setReplyCluesBodySchema, setReplyJobBodySchema } from '../schemas/api.schema.js';
import type { ExpectedReplyService } from '../services/expected-reply.service.js';
import type { ReplyService } from '../services/reply.service.js';

/** Employers' replies found in the owner's email, and what helps to find them (milestone O1-d). */
export function createReplyController(replies: ReplyService, expected: ExpectedReplyService, logger: Logger) {
  return {
    list: async (_req: Request, res: Response): Promise<void> => {
      try {
        res.json({ data: await replies.list() });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    report: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        res.json({ data: await replies.report(id, reportReplyBodySchema.parse(req.body), callerOf(res)) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    /** Which job an email is about. */
    setJob: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        await replies.setJob(id, setReplyJobBodySchema.parse(req.body));
        res.json({ data: { id } });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    /** Owner only: who they are waiting to hear from, with the address they applied with. */
    expected: async (_req: Request, res: Response): Promise<void> => {
      try {
        res.json({ data: await expected.list() });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    setClues: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        res.json({ data: await expected.setClues(id, setReplyCluesBodySchema.parse(req.body)) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },
  };
}
