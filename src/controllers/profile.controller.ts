import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { sendError } from '../lib/errors.js';
import { callerOf } from '../middleware/api-key.js';
import { idParamSchema } from '../schemas/api.schema.js';
import { addDocumentQuerySchema, checkProfileBodySchema, updateDocumentBodySchema, updateProfileBodySchema } from '../schemas/profile.schema.js';
import type { ProfileService } from '../services/profile.service.js';

/** The owner's profile (milestone P2). Agents may read and change it; undoing and removing are the owner's. */
export function createProfileController(profile: ProfileService, logger: Logger) {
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
    get: (_req: Request, res: Response) => answer(res, () => profile.get()),
    update: (req: Request, res: Response) => answer(res, async () => profile.update(updateProfileBodySchema.parse(req.body), callerOf(res))),
    check: (req: Request, res: Response) => answer(res, async () => profile.check(callerOf(res), checkProfileBodySchema.parse(req.body ?? {}).ownerSaid)),
    changes: (_req: Request, res: Response) => answer(res, () => profile.changes()),
    undo: (req: Request, res: Response) => answer(res, async () => profile.undo(id(req))),
    addDocument: (req: Request, res: Response) =>
      answer(res, async () => profile.addDocument(addDocumentQuerySchema.parse(req.query), Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0), callerOf(res)), 201),
    document: (req: Request, res: Response) => answer(res, async () => profile.documentPath(id(req))),
    updateDocument: (req: Request, res: Response) =>
      answer(res, async () => {
        updateDocumentBodySchema.parse(req.body);
        return profile.makeMain(id(req));
      }),
    removeDocument: (req: Request, res: Response) => answer(res, async () => profile.removeDocument(id(req))),
  };
}
