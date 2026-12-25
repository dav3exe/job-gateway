import { z } from 'zod';
import { MAIN_FILE, MAX_SKILL_BYTES, MAX_SKILL_FILES, pathProblem, textProblem } from '../lib/skill-rules.js';

export const skillSlugSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'A skill slug is lower-case letters, digits and single hyphens.');

/** The catalogue's own checks (src/lib/skill-rules.ts): the gateway does not trust the browser that sends the offer. */
const ruleOf = (check: (value: string) => string | null) => (value: string, ctx: z.RefinementCtx) => {
  const message = check(value);
  if (message) ctx.addIssue({ code: 'custom', message });
};

/** One file: a plain relative path to a text file, with no hidden characters and no command that runs as it loads. */
const skillFileSchema = z.strictObject({
  path: z.string().superRefine(ruleOf(pathProblem)),
  text: z.string().max(MAX_SKILL_BYTES).superRefine(ruleOf(textProblem)),
});

/** POST /api/skills/offers: the published skill, from the hosted catalogue, sent by the owner's browser. */
export const skillOfferBodySchema = z
  .strictObject({
    slug: skillSlugSchema,
    version: z.number().int().min(1),
    name: z.string().trim().min(1).max(80),
    whatItDoes: z.string().trim().min(1).max(1000),
    files: z.array(skillFileSchema).min(1).max(MAX_SKILL_FILES),
    contentHash: z.string().regex(/^[0-9a-f]{64}$/, 'contentHash is 64 lower-case hex characters.'),
  })
  .refine((body) => body.files.some((file) => file.path === MAIN_FILE), { error: `A skill needs a ${MAIN_FILE}.` })
  .refine((body) => new Set(body.files.map((file) => file.path)).size === body.files.length, { error: 'Two files have the same path.' })
  .refine((body) => body.files.reduce((sum, file) => sum + Buffer.byteLength(file.text, 'utf8'), 0) <= MAX_SKILL_BYTES, {
    error: `A skill is at most ${String(MAX_SKILL_BYTES)} bytes.`,
  });
export type SkillOfferBody = z.infer<typeof skillOfferBodySchema>;

export const skillSlugParamSchema = z.object({ slug: skillSlugSchema });
export const skillOfferParamSchema = z.object({ id: z.uuid() });

/** What the agent did with a skill offer. */
export const skillReportStatusSchema = z.enum(['installed', 'removed', 'declined', 'failed']);

/** PUT /api/skills/offers/<id>: what the agent did. installed and removed answer their own kind of offer only. */
export const skillReportBodySchema = z
  .strictObject({
    status: skillReportStatusSchema,
    note: z.string().trim().max(500).optional(),
  })
  .refine((body) => body.status !== 'failed' || (body.note !== undefined && body.note.length > 0), { error: 'Say why it failed in note.' });
export type SkillReportBody = z.infer<typeof skillReportBodySchema>;
