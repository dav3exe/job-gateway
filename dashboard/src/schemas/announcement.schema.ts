import { z } from 'zod';

const MAX_LINES = 10;
const MAX_LINE = 200;

/** One item a line, blank lines dropped. */
export const toLines = (text: string): string[] =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

const linesField = (what: string) =>
  z
    .string()
    .max(MAX_LINES * (MAX_LINE + 2))
    .refine((text) => toLines(text).length <= MAX_LINES, { error: `At most ${String(MAX_LINES)} ${what}, one a line.` })
    .refine((text) => toLines(text).every((line) => line.length <= MAX_LINE), { error: `Keep each line under ${String(MAX_LINE)} characters.` });

/**
 * The news and updates email an admin writes on the Admin page (M1-5). The form's own shape: the New and Fixed
 * lists are one box each, one item a line. The server parses the same schema.
 */
export const announcementFormSchema = z
  .object({
    headline: z.string().trim().min(5, { error: 'Write a headline of at least 5 characters.' }).max(150, { error: 'Keep the headline under 150 characters.' }),
    intro: z.string().trim().min(1, { error: 'Write a line or two under the headline.' }).max(600, { error: 'Keep this under 600 characters.' }),
    added: linesField('new things'),
    fixed: linesField('fixes'),
    desktopVersion: z.string().trim().regex(/^(\d{1,3}\.\d{1,3}\.\d{1,3})?$/, { error: 'Write a version like 0.3.0, or leave it empty.' }),
    notesUrl: z
      .string()
      .trim()
      .max(500, { error: 'Keep the address under 500 characters.' })
      .refine((value) => value === '' || z.url({ protocol: /^https$/ }).safeParse(value).success, { error: 'Use a full https:// address, or leave it empty.' }),
  })
  .refine((form) => toLines(form.added).length + toLines(form.fixed).length > 0, { error: 'Say at least one new thing or fix.', path: ['added'] });
export type AnnouncementForm = z.infer<typeof announcementFormSchema>;

export const EMPTY_ANNOUNCEMENT: AnnouncementForm = { headline: '', intro: '', added: '', fixed: '', desktopVersion: '', notesUrl: '' };
