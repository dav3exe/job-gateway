import { z } from 'zod';
import { CATEGORY_CHOICES, LICENCE_CHOICES } from '@/schemas/skill.schema';
import { KEPT_FORM_PREFIX } from './gateway-pairing';

const text = z.string();

/** A half-filled Add a skill form: only its shape is checked, because half-filled is the point. */
const keptSchema = z.object({
  step: z.number().int().min(0).max(2),
  reached: z.number().int().min(0).max(2),
  values: z.object({
    name: text, summary: text, whatItDoes: text, sourceUrl: text, sourceRef: text, author: text, otherLicence: text, changes: text, permissionNote: text,
    files: z.array(z.object({ path: text, text })).min(1),
    origin: z.enum(['team', 'copied']),
    licence: z.enum(LICENCE_CHOICES),
    categories: z.array(z.enum(CATEGORY_CHOICES)),
  }),
});
export type KeptForm = z.infer<typeof keptSchema>;

/**
 * Keeps an unfinished Add a skill form in this browser (localStorage, so it survives closing the tab), until the skill
 * is saved, the admin starts again or signs out. `name` keeps a suggestion's form apart from a new one.
 */
export function readKeptForm(name: string): KeptForm | null {
  try {
    return keptSchema.safeParse(JSON.parse(window.localStorage.getItem(KEPT_FORM_PREFIX + name) ?? 'null')).data ?? null;
  } catch {
    return null;
  }
}

export function keepForm(name: string, form: KeptForm): void {
  try {
    window.localStorage.setItem(KEPT_FORM_PREFIX + name, JSON.stringify(form));
  } catch {
    // Storage refused or full: the form still works, it is only not kept.
  }
}

export function forgetForm(name: string): void {
  try {
    window.localStorage.removeItem(KEPT_FORM_PREFIX + name);
  } catch {
    // Nothing was kept.
  }
}
