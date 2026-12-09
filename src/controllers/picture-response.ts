import type { Response } from 'express';
import type { Logger } from 'pino';
import { notFound, sendError } from '../lib/errors.js';
import type { PictureFile } from '../services/picture.service.js';

/**
 * Sends a saved chat picture or site logo with the type its bytes showed when it was saved, cached briefly
 * and privately (the dashboard asks again with ?v= when it changes).
 */
export async function sendPicture(res: Response, load: (() => Promise<PictureFile>) | undefined, logger: Logger): Promise<void> {
  try {
    if (!load) throw notFound('Picture');
    const file = await load();
    res.type(file.mimetype);
    res.set('Cache-Control', 'private, max-age=300');
    res.set('X-Content-Type-Options', 'nosniff');
    res.sendFile(file.path, (error) => {
      if (!error) return;
      // Before anything was sent the client gets a 404; after, the only thing left is to close the response.
      if (res.headersSent) res.destroy();
      else sendError(res, notFound('Picture'), logger);
    });
  } catch (error) {
    sendError(res, error, logger);
  }
}
