import { z } from 'zod';

/**
 * A pasted address as a web URL: "indeed.com/jobs" gains https://, anything that is not http(s)
 * (javascript:, data:, a plain word) gives null. The gateway normalises and checks it again.
 */
export function toWebUrl(input: string): string | null {
  const value = input.trim();
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return url.hostname.includes('.') ? url.toString() : null;
  } catch {
    return null;
  }
}

/** The paste form. Field names match the gateway's POST /api/sources body. */
export const jobSiteFormSchema = z.object({
  url: z
    .string()
    .trim()
    .min(1, { error: 'Paste the job site’s address.' })
    .max(2000, { error: 'That address is too long.' })
    .refine((value) => toWebUrl(value) !== null, { error: 'Enter a web address, like indeed.com or https://jobs.example.com/search.' }),
  searchFor: z.string().trim().max(1000, { error: 'Keep it under 1000 characters.' }),
});

export type JobSiteFormInput = z.infer<typeof jobSiteFormSchema>;

/** A field error goes on its field; anything else is shown for the whole form. */
export type JobSiteFormResult = { ok: true; message: string } | { ok: false; message: string; field?: keyof JobSiteFormInput };
