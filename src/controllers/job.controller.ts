import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { sendError } from '../lib/errors.js';
import { setFileSafety } from '../lib/file-safety.js';
import type { CaptureService } from '../services/capture.service.js';
import { checkWriting } from '../lib/writing-checks.js';
import { callerOf } from '../middleware/api-key.js';
import {
  approveDraftBodySchema,
  captureBodySchema,
  captureScreenshotQuerySchema,
  captureStageParamSchema,
  checkWritingBodySchema,
  createJobBodySchema,
  idParamSchema,
  listJobsQuerySchema,
  markDraftSentBodySchema,
  requestDraftChangesBodySchema,
  saveDraftBodySchema,
  setOutcomeBodySchema,
  summaryQuerySchema,
  updateJobBodySchema,
} from '../schemas/api.schema.js';
import type { DraftService } from '../services/draft.service.js';
import type { JobQueryService } from '../services/job-query.service.js';

export function createJobController(jobs: JobQueryService, drafts: DraftService, captures: CaptureService, logger: Logger) {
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
        res.json({ data: await jobs.update(id, body, callerOf(res)) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    /** Both keys: the owner says how it went, or the agent records what the owner told it or a reply it saw. */
    setOutcome: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        const body = setOutcomeBodySchema.parse(req.body);
        res.json({ data: await jobs.setOutcome(id, body, callerOf(res)) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    history: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        res.json({ data: await jobs.history(id) });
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

    /** The agent attaches what it entered in a website application form to the current draft (one per stage). */
    attachCapture: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        const body = captureBodySchema.parse(req.body);
        res.json({ data: await captures.attach(id, body) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    /** The screenshot for a stage already attached: the raw image is the body, the draft version is ?version=. */
    captureScreenshot: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id, stage } = captureStageParamSchema.parse(req.params);
        const { version } = captureScreenshotQuerySchema.parse(req.query);
        const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        res.json({ data: await captures.setScreenshot(id, stage, version, bytes) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    /** Owner only, through a signed link: one capture's screenshot. */
    captureFile: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        const file = await captures.screenshot(id);
        res.type(file.mimetype);
        res.set('Cache-Control', 'no-store');
        setFileSafety(res, file.mimetype);
        res.sendFile(file.path, (error) => {
          if (error && !res.headersSent) sendError(res, error, logger);
        });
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
