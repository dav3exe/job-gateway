import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { sendError } from '../lib/errors.js';
import { noticeParamSchema } from '../schemas/notice.schema.js';
import type { NoticeService } from '../services/notice.service.js';

/** Notices from the Job Gateway team (milestone A2). Either key. */
export function createNoticeController(notices: NoticeService, logger: Logger) {
  return {
    list: async (req: Request, res: Response): Promise<void> => {
      try {
        res.json({ data: { items: await notices.list({ unread: req.query.unread === 'true' }) } });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    markRead: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = noticeParamSchema.parse(req.params);
        res.json({ data: await notices.markRead(id) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },
  };
}
