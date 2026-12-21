import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { sendError } from '../lib/errors.js';
import { skillOfferBodySchema, skillOfferParamSchema, skillReportBodySchema, skillSlugParamSchema } from '../schemas/skill.schema.js';
import type { SkillOfferService } from '../services/skill-offer.service.js';

/** Skills the owner offers to their agent (milestone S2). */
export function createSkillController(skills: SkillOfferService, logger: Logger) {
  return {
    /** Either key: where each offered skill stands. */
    list: async (_req: Request, res: Response): Promise<void> => {
      try {
        res.json({ data: { items: await skills.list() } });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    /** Either key: the offers waiting for the agent, with their files. */
    waiting: async (_req: Request, res: Response): Promise<void> => {
      try {
        res.json({ data: { items: await skills.waiting() } });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    /** Owner only (checked by the route). */
    offer: async (req: Request, res: Response): Promise<void> => {
      try {
        res.status(201).json({ data: await skills.offer(skillOfferBodySchema.parse(req.body)) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    /** Owner only (checked by the route). */
    requestRemoval: async (req: Request, res: Response): Promise<void> => {
      try {
        const { slug } = skillSlugParamSchema.parse(req.params);
        res.status(201).json({ data: await skills.requestRemoval(slug) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },

    /** Either key: the agent's report. */
    report: async (req: Request, res: Response): Promise<void> => {
      try {
        const { id } = skillOfferParamSchema.parse(req.params);
        res.json({ data: await skills.report(id, skillReportBodySchema.parse(req.body)) });
      } catch (error) {
        sendError(res, error, logger);
      }
    },
  };
}
