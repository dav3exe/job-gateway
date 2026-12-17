import { z } from 'zod';

/** The catalogue's limits (dashboard/src/lib/skill-rules.ts): 20 files, 300,000 UTF-8 bytes in all. */
export const MAX_SKILL_FILES = 20;
export const MAX_SKILL_BYTES = 300_000;

export const skillSlugSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'A skill slug is lower-case letters, digits and single hyphens.');

/** A relative path inside the skill's folder: no leading slash, no "..", no backslashes. */
const skillPathSchema = z
  .string()
  .min(1)
  .max(200)
  .refine((path) => !path.startsWith('/') && !path.includes('\\') && !path.split('/').some((part) => part === '' || part === '.' || part === '..'), {
    error: 'A file path must stay inside the skill folder.',
  });

/** POST /api/skills/offers: the published skill, from the hosted catalogue, sent by the owner's browser. */
export const skillOfferBodySchema = z
  .strictObject({
    slug: skillSlugSchema,
    version: z.number().int().min(1),
    name: z.string().trim().min(1).max(80),
    whatItDoes: z.string().trim().min(1).max(1000),
    files: z.array(z.strictObject({ path: skillPathSchema, text: z.string().max(MAX_SKILL_BYTES) })).min(1).max(MAX_SKILL_FILES),
    contentHash: z.string().regex(/^[0-9a-f]{64}$/, 'contentHash is 64 lower-case hex characters.'),
  })
  .refine((body) => body.files.some((file) => file.path === 'SKILL.md'), { error: 'A skill needs a SKILL.md.' })
  .refine((body) => new Set(body.files.map((file) => file.path)).size === body.files.length, { error: 'Two files have the same path.' })
  .refine((body) => body.files.reduce((sum, file) => sum + Buffer.byteLength(file.text, 'utf8'), 0) <= MAX_SKILL_BYTES, {
    error: `A skill is at most ${String(MAX_SKILL_BYTES)} bytes.`,
  });
export type SkillOfferBody = z.infer<typeof skillOfferBodySchema>;

export const skillSlugParamSchema = z.object({ slug: skillSlugSchema });
export const skillOfferParamSchema = z.object({ id: z.uuid() });

/** PUT /api/skills/offers/<id>: what the agent did. installed and removed answer their own kind of offer only. */
export const skillReportBodySchema = z
  .strictObject({
    status: z.enum(['installed', 'removed', 'declined', 'failed']),
    note: z.string().trim().max(500).optional(),
  })
  .refine((body) => body.status !== 'failed' || (body.note !== undefined && body.note.length > 0), { error: 'Say why it failed in note.' });
export type SkillReportBody = z.infer<typeof skillReportBodySchema>;
