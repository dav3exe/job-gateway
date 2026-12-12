import type { NextFunction, Request, Response } from 'express';
import type { Logger } from 'pino';
import { AppError, sendError } from '../lib/errors.js';
import type { FileKind, FileLinks } from '../lib/file-links.js';
import { createFileLinksBodySchema, idParamSchema } from '../schemas/api.schema.js';

export function createFileLinkController(links: FileLinks, logger: Logger) {
  return {
    /** Owner only: links for up to 200 files at once, each valid for 60 seconds. */
    create: (req: Request, res: Response): void => {
      try {
        const { files } = createFileLinksBodySchema.parse(req.body);
        res.set('Cache-Control', 'no-store');
        res.status(201).json({ data: { items: files.map(({ kind, id }) => links.sign(kind, id)) } });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    /** Lets a request through to the file only with a valid, unexpired link for exactly that file. */
    requireLink:
      (kind: FileKind) =>
      (req: Request, res: Response, next: NextFunction): void => {
        const parsed = idParamSchema.safeParse(req.params);
        if (parsed.success && links.verify(kind, parsed.data.id, req.query.expires, req.query.signature)) {
          // The link changes every minute, so caching it helps no one; the file is the owner's.
          res.set('Referrer-Policy', 'no-referrer');
          next();
          return;
        }
        sendError(res, new AppError(403, 'FORBIDDEN', 'This file link is not valid or has expired. Ask for a new one.'), logger);
      },
  };
}
