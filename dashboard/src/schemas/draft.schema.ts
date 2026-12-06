import { z } from 'zod';

/** Your edits to a draft before approving it; same limits as the gateway. */
export const draftEditSchema = z.object({
  subject: z.string().trim().max(300, { error: 'Keep the subject under 300 characters.' }),
  text: z.string().trim().min(1, { error: 'The message cannot be empty.' }).max(10_000, { error: 'Keep the message under 10,000 characters.' }),
});
export type DraftEditInput = z.infer<typeof draftEditSchema>;

/** What the agent should change, when you send a draft back. */
export const draftBackSchema = z.object({
  note: z.string().trim().min(1, { error: 'Say what to change.' }).max(2000, { error: 'Keep it under 2,000 characters.' }),
});
export type DraftBackInput = z.infer<typeof draftBackSchema>;
