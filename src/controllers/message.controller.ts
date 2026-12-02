import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { sendError } from '../lib/errors.js';
import { idParamSchema, listMessagesQuerySchema } from '../schemas/api.schema.js';
import type { MessageService } from '../services/message.service.js';

export function createMessageController(messages: MessageService, logger: Logger) {
  return {
    list: async (req: Request, res: Response): Promise<void> => {
      try {
        const query = listMessagesQuerySchema.parse(req.query);
        res.json({ data: await messages.list(query) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    media: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        const file = await messages.mediaFile(id);
        res.type(file.mimetype);
        res.set('Cache-Control', 'no-store');
        res.sendFile(file.path, (error) => {
          if (error && !res.headersSent) sendError(res, error, logger);
        });
      } catch (error) {
        sendError(res, error, logger);
      }
    },
  };
}
