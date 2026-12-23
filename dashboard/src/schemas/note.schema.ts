import { z } from 'zod';

export const noteScopeSchema = z.enum(['everything', 'whatsapp', 'telegram', 'web']);
export type NoteScope = z.infer<typeof noteScopeSchema>;

/** One thing about how the owner likes things done; mirrors the gateway's NoteDto. */
export const noteSchema = z.object({
  id: z.string(),
  text: z.string(),
  scope: noteScopeSchema.catch('everything'),
  status: z.enum(['kept', 'removed']),
  ownerSaid: z.string().nullable(),
  agentName: z.string().nullable(),
  replacedText: z.string().nullable(),
  removedSaid: z.string().nullable(),
  removedBy: z.string().nullable(),
  isNew: z.boolean(),
  changedAt: z.string(),
});
export type Note = z.infer<typeof noteSchema>;
export const notesSchema = z.object({ items: z.array(noteSchema) });
export const notesSeenSchema = z.object({ seen: z.number() });
