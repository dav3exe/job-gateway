import { z } from 'zod';
import { CATEGORY_IDS, MAX_CATEGORIES } from '@/lib/skill-categories';
import { readHead, SKILL_CHECKS, SKILL_LICENCES, type SkillCheckKey } from '@/lib/skill-rules';
import { hasHiddenCharacters, MAIN_FILE, MAX_SKILL_BYTES, MAX_SKILL_FILES, pathProblem, textProblem } from '@/shared/skill-rules';

/** Windows line endings and a leading byte order mark are not content: without them a hash is the same everywhere. */
export const unixText = (text: string) => text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');

const addProblem = (check: (value: string) => string | null) => (value: string, ctx: z.RefinementCtx) => {
  const message = check(value);
  if (message) ctx.addIssue({ code: 'custom', message });
};

const fileSchema = z.object({
  path: z.string().trim().superRefine(addProblem(pathProblem)),
  text: z.string().overwrite(unixText).superRefine(addProblem(textProblem)),
});

const HIDDEN_MESSAGE = 'This has a hidden or unreadable character. Type it again instead of pasting it.';

/** One short line of plain words. */
export const line = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep this under ${String(max)} characters.`)
    .refine((value) => !/[\r\n]/.test(value), 'Keep this to one line.')
    .refine((value) => !hasHiddenCharacters(value), HIDDEN_MESSAGE);
export const words = (max: number) =>
  z
    .string()
    .trim()
    .overwrite(unixText)
    .max(max, `Keep this under ${String(max)} characters.`)
    .refine((value) => !hasHiddenCharacters(value), HIDDEN_MESSAGE);

export const httpsUrl = line(2000).refine((value) => {
  if (value === '') return true;
  const url = URL.parse(value);
  return url?.protocol === 'https:' && url.username === '' && url.password === '';
}, 'Use a full https:// address.');

/** Where owners find a skill, or `none` (lib/skill-categories.ts). */
export const CATEGORY_CHOICES = [...CATEGORY_IDS, 'none'] as const;
const TOO_MANY = `Choose ${String(MAX_CATEGORIES)} categories at most.`;
export const categoriesSchema = z.array(z.enum(CATEGORY_IDS)).min(1, 'Choose at least one category.').max(MAX_CATEGORIES, TOO_MANY);

export const LICENCE_CHOICES = [...SKILL_LICENCES.map((licence) => licence.id), 'other', 'none'] as const;

/**
 * The admin's form for a draft. A draft may still lack what publishing needs (a licence, say): publishBlockers says
 * so. The files must always be sound, because a draft is already shown and kept.
 */
export const skillDraftSchema = z
  .object({
    name: line(80).min(1, 'Give the skill a name.'),
    summary: line(160).min(1, 'Say in one line what it is for.'),
    whatItDoes: words(1000).min(1, 'Say in plain words what it does.'),
    categories: z.array(z.enum(CATEGORY_CHOICES)).min(1, 'Choose at least one category, or “None of these fit”.').max(MAX_CATEGORIES, TOO_MANY),
    files: z.array(fileSchema).min(1, 'Add the skill’s files.').max(MAX_SKILL_FILES, `A skill can have ${String(MAX_SKILL_FILES)} files at most.`),
    origin: z.enum(['team', 'copied']),
    sourceUrl: httpsUrl,
    sourceRef: line(200),
    author: line(120),
    licence: z.enum(LICENCE_CHOICES),
    otherLicence: line(80),
    changes: words(500),
    permissionNote: words(1000),
  })
  .superRefine((draft, ctx) => {
    const main = draft.files.findIndex((file) => file.path === MAIN_FILE);
    if (main === -1) {
      ctx.addIssue({ code: 'custom', path: ['files', 0, 'path'], message: `One file must be called ${MAIN_FILE}.` });
    } else {
      const head = readHead(draft.files[main]?.text ?? '');
      if ('problem' in head) ctx.addIssue({ code: 'custom', path: ['files', main, 'text'], message: head.problem });
    }
    const seen = new Set<string>();
    for (const [index, file] of draft.files.entries()) {
      // Windows and macOS treat names that differ only in case as one file.
      const path = file.path.toLowerCase();
      if (seen.has(path)) ctx.addIssue({ code: 'custom', path: ['files', index, 'path'], message: 'Another file already has this name.' });
      seen.add(path);
    }
    const bytes = new TextEncoder().encode(draft.files.map((file) => file.text).join('')).length;
    if (bytes > MAX_SKILL_BYTES) {
      ctx.addIssue({ code: 'custom', path: ['files', 0, 'text'], message: `The files are too long together: ${String(MAX_SKILL_BYTES / 1000)} KB at most.` });
    }
    if (draft.origin === 'copied' && !draft.sourceUrl) ctx.addIssue({ code: 'custom', path: ['sourceUrl'], message: 'Paste the address of the original.' });
    if (draft.origin === 'copied' && draft.licence === 'other' && !draft.otherLicence) {
      ctx.addIssue({ code: 'custom', path: ['otherLicence'], message: 'Write the licence’s name.' });
    }
  });

export type SkillDraftInput = z.infer<typeof skillDraftSchema>;

export const versionIdSchema = z.uuid();

/** Which version of a draft the admin had on screen: a save or publish of an older one is refused. */
export const revisionSchema = z.iso.datetime();

export const publishSchema = z.object({
  id: versionIdSchema,
  revision: revisionSchema,
  checks: z.object(Object.fromEntries(SKILL_CHECKS.map((check) => [check.key, z.literal(true, 'Tick every check first.')])) as Record<SkillCheckKey, z.ZodLiteral<true>>),
});

/** GET /api/skills: what owners see of the published skills. */
export const publishedSkillsSchema = z.object({
  data: z.array(
    z.object({
      slug: z.string(),
      name: z.string(),
      summary: z.string(),
      whatItDoes: z.string(),
      categories: z.array(z.string()),
      version: z.number(),
      credit: z.object({ author: z.string(), licence: z.string().nullable(), sourceUrl: z.string() }).nullable(),
    }),
  ),
});

export type PublishedSkill = z.infer<typeof publishedSkillsSchema>['data'][number];

export const skillSlugParamSchema = z.object({ slug: z.string().min(1).max(64) });

/** GET /api/skills/<slug>: one published skill with its files, for the owner's browser to offer to their gateway (S2). */
export const skillPackageSchema = z.object({
  data: z.object({
    slug: z.string(),
    version: z.number(),
    name: z.string(),
    whatItDoes: z.string(),
    files: z.array(z.object({ path: z.string(), text: z.string() })),
    contentHash: z.string(),
  }),
});
export type SkillPackage = z.infer<typeof skillPackageSchema>['data'];
