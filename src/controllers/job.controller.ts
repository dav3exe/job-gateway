import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { sendError } from '../lib/errors.js';
import { checkWriting } from '../lib/writing-checks.js';
import { callerOf } from '../middleware/api-key.js';
import {
  approveDraftBodySchema,
  checkWritingBodySchema,
  createJobBodySchema,
  idParamSchema,
  listJobsQuerySchema,
  markDraftSentBodySchema,
  requestDraftChangesBodySchema,
  saveDraftBodySchema,
  summaryQuerySchema,
  updateJobBodySchema,
} from '../schemas/api.schema.js';
import type { DraftService } from '../services/draft.service.js';
import type { JobQueryService } from '../services/job-query.service.js';

export function createJobController(jobs: JobQueryService, drafts: DraftService, logger: Logger) {
  return {
    list: async (req: Request, res: Response): Promise<void> => {
      try {
        const query = listJobsQuerySchema.parse(req.query);
        res.json({ data: await jobs.list(query) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    /** 201 with the new job, or 200 with the stored one when this listing was already reported. */
    create: async (req: Request, res: Response): Promise<void> => {
      try {
        const body = createJobBodySchema.parse(req.body);
        const { job, created } = await jobs.create(body, callerOf(res));
        res.status(created ? 201 : 200).json({ data: job });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    summary: async (req: Request, res: Response): Promise<void> => {
      try {
        const { kind, since } = summaryQuerySchema.parse(req.query);
        res.json({ data: await jobs.summary(kind, since) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    get: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        res.json({ data: await jobs.get(id) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    update: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        const body = updateJobBodySchema.parse(req.body);
        res.json({ data: await jobs.update(id, body) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    /** Both keys: the agent saves its draft (or records what it sent); the owner may write one too. */
    saveDraft: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        const body = saveDraftBodySchema.parse(req.body);
        res.json({ data: await drafts.save(id, body) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    /** Owner key only (checked by the route). 409 when the draft changed since the owner saw it. */
    approveDraft: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        const body = approveDraftBodySchema.parse(req.body);
        res.json({ data: await drafts.approve(id, body) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    /** Owner key only (checked by the route). */
    requestDraftChanges: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        const { version, note } = requestDraftChangesBodySchema.parse(req.body);
        res.json({ data: await drafts.requestChanges(id, version, note) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    /** The writing checks on text the caller is about to send; nothing is stored. */
    checkWriting: (req: Request, res: Response): void => {
      try {
        const body = checkWritingBodySchema.parse(req.body);
        res.json({ data: { checks: checkWriting({ text: body.text, subject: body.subject ?? null, channel: body.channel }) } });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    markDraftSent: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        const { version } = markDraftSentBodySchema.parse(req.body);
        res.json({ data: await drafts.markSent(id, version) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },
  };
}
