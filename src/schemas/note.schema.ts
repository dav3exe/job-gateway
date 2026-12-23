import { z } from 'zod';

/** Where a note applies. */
export const noteScopeSchema = z.enum(['everything', 'whatsapp', 'telegram', 'web']);
export type NoteScope = z.infer<typeof noteScopeSchema>;

const noteText = z.string().trim().min(3, { error: 'Write what your agents should know.' }).max(300, { error: 'Keep it under 300 characters.' });
const ownerSaid = z.string().trim().min(1).max(500);
const agentName = z.string().trim().min(1).max(60);

/** POST /api/notes. ownerSaid and agentName are for agents; replaces rewords a note instead of adding one. */
export const saveNoteBodySchema = z.strictObject({
  text: noteText,
  scope: noteScopeSchema.optional(),
  replaces: z.string().min(1).max(64).optional(),
  ownerSaid: ownerSaid.optional(),
  agentName: agentName.optional(),
});
export type SaveNoteBody = z.infer<typeof saveNoteBodySchema>;

export const updateNoteBodySchema = z
  .strictObject({ text: noteText.optional(), scope: noteScopeSchema.optional() })
  .refine((body) => body.text !== undefined || body.scope !== undefined, { error: 'Nothing to change.' });
export type UpdateNoteBody = z.infer<typeof updateNoteBodySchema>;

export const removeNoteBodySchema = z.strictObject({ ownerSaid: ownerSaid.optional(), agentName: agentName.optional() });
export type RemoveNoteBody = z.infer<typeof removeNoteBodySchema>;
