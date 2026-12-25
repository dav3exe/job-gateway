import { z } from 'zod';
import { normalizeWebUrl } from '@/shared/url';
import { httpsUrl, line, words } from './skill.schema';

export const SUGGESTION_STATUSES = ['new', 'accepted', 'added', 'declined'] as const;
export type SuggestionStatus = (typeof SUGGESTION_STATUSES)[number];

/** "Suggest a skill" on the Agent page (S3). */
export const suggestionSchema = z.object({
  name: line(80).min(1, 'Give the skill a name.'),
  // One spelling per page, so the same link is recognised when it comes again.
  sourceUrl: httpsUrl
    .refine((value) => value !== '', 'Paste the link to the skill.')
    .refine((value) => value === '' || normalizeWebUrl(value) !== null, 'Use a full https:// address.')
    .overwrite((value) => normalizeWebUrl(value) ?? value)
    .max(2000, 'That link is too long.'),
  reason: words(500).min(1, 'Say what it should help with.'),
});
export type SuggestionInput = z.infer<typeof suggestionSchema>;

/** What the person who suggested it sees. */
export const mySuggestionSchema = z.object({
  id: z.string(),
  name: z.string(),
  sourceUrl: z.string(),
  status: z.enum(SUGGESTION_STATUSES),
  /** Why it was declined. */
  note: z.string().nullable(),
  /** The published skill it became, by the name owners see. */
  skillName: z.string().nullable(),
  createdAt: z.string(),
});
export type MySuggestion = z.infer<typeof mySuggestionSchema>;

export const suggestionIdSchema = z.uuid();
export const declineNoteSchema = words(300).min(1, 'Give a short reason. The person who suggested it reads it.');

/** At most this many of a person's suggestions wait for an answer at once. A lifetime limit would lock people out for good: they cannot delete one. */
export const SUGGESTIONS_WAITING = 20;
export const tooManyWaiting = `You have ${String(SUGGESTIONS_WAITING)} suggestions waiting for our team. You can send more once we've answered some.`;
