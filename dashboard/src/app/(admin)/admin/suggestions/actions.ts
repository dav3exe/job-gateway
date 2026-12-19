'use server';

import { revalidatePath } from 'next/cache';
import { describeError } from '@/lib/api-response';
import { db, type Db } from '@/lib/db';
import { databaseUrl } from '@/lib/env';
import { requireAdmin } from '@/lib/session';
import { declineNoteSchema, suggestionIdSchema } from '@/schemas/skill-suggestion.schema';
import { acceptSuggestion, declineSuggestion } from '@/services/skill-suggestion.service';

/** `toAdd`: the skill's files are the next thing to add. */
export type SuggestionActionResult = { ok: true; toAdd: boolean } | { ok: false; message: string };

/** Each is a public endpoint of its own: the admin check comes first, outside the try, as in the skill actions. */
async function asAdmin(action: string, run: (accounts: Db) => Promise<{ toAdd: boolean }>): Promise<SuggestionActionResult> {
  await requireAdmin();
  try {
    const result = await run(db(databaseUrl()));
    revalidatePath('/admin', 'layout');
    return { ok: true, ...result };
  } catch (error) {
    return { ok: false, message: describeError(error, action).message };
  }
}

export async function acceptSuggestionAction(id: string): Promise<SuggestionActionResult> {
  return asAdmin('Accepting a suggestion', (accounts) => acceptSuggestion(accounts, suggestionIdSchema.parse(id)));
}

export async function declineSuggestionAction(id: string, note: string): Promise<SuggestionActionResult> {
  return asAdmin('Declining a suggestion', async (accounts) => {
    await declineSuggestion(accounts, suggestionIdSchema.parse(id), declineNoteSchema.parse(note));
    return { toAdd: false };
  });
}
