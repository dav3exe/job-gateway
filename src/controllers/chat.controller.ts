import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { sendError } from '../lib/errors.js';
import {
  chatMessagesQuerySchema,
  idParamSchema,
  listChatsQuerySchema,
  purgeQuerySchema,
  updateChatBodySchema,
} from '../schemas/api.schema.js';
import type { ChatService } from '../services/chat.service.js';
import type { MessageService } from '../services/message.service.js';
import type { PictureService } from '../services/picture.service.js';
import { sendPicture } from './picture-response.js';

export function createChatController(
  chats: ChatService,
  messages: MessageService,
  logger: Logger,
  pictures?: Pick<PictureService, 'chatPicture'>,
) {
  return {
    /** Owner only. 404 when the chat has no saved picture or is not watched. */
    picture: async (req: Request, res: Response): Promise<void> => {
      const parsed = idParamSchema.safeParse(req.params);
      await sendPicture(res, parsed.success && pictures ? () => pictures.chatPicture(parsed.data.id) : undefined, logger);
    },

    list: async (req: Request, res: Response): Promise<void> => {
      try {
        const query = listChatsQuerySchema.parse(req.query);
        res.json({ data: await chats.list(query) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    get: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        res.json({ data: await chats.get(id) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    update: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        const body = updateChatBodySchema.parse(req.body);
        res.json({ data: await chats.update(id, body) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    listMessages: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        const query = chatMessagesQuerySchema.parse(req.query);
        res.json({ data: await messages.listForChat(id, query) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    purgeMessages: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = idParamSchema.parse(req.params);
        purgeQuerySchema.parse(req.query);
        res.json({ data: await messages.purgeChat(id) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },
  };
}
