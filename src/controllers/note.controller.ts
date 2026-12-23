import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { sendError } from '../lib/errors.js';
import { callerOf } from '../middleware/api-key.js';
import { idParamSchema } from '../schemas/api.schema.js';
import { removeNoteBodySchema, saveNoteBodySchema, updateNoteBodySchema } from '../schemas/note.schema.js';
import type { NoteService } from '../services/note.service.js';

/** How the owner likes things done (milestone P2). Agents save and remove notes in the owner's words; editing and undoing are the owner's. */
export function createNoteController(notes: NoteService, logger: Logger) {
  const answer = async (res: Response, work: () => Promise<unknown>, status = 200): Promise<void> => {
    try {
      const data = await work();
      res.status(status).json({ data });
    } catch (error) {
      sendError(res, error, logger);
    }
  };
  const id = (req: Request) => idParamSchema.parse(req.params).id;

  return {
    list: (_req: Request, res: Response) => answer(res, () => notes.list(callerOf(res))),
    save: (req: Request, res: Response) => answer(res, async () => notes.save(saveNoteBodySchema.parse(req.body), callerOf(res)), 201),
    update: (req: Request, res: Response) => answer(res, async () => notes.update(id(req), updateNoteBodySchema.parse(req.body))),
    remove: (req: Request, res: Response) => answer(res, async () => notes.remove(id(req), removeNoteBodySchema.parse(req.body ?? {}), callerOf(res))),
    restore: (req: Request, res: Response) => answer(res, async () => notes.restore(id(req))),
    markSeen: (_req: Request, res: Response) => answer(res, () => notes.markSeen()),
  };
}
