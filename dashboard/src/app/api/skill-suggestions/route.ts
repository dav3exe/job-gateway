import { fail, ok, readJson, requireAccount } from '@/lib/api-response';
import { suggestionSchema } from '@/schemas/skill-suggestion.schema';
import { mySuggestions, suggestSkill } from '@/services/skill-suggestion.service';

/** The skills the signed-in account suggested. Session only: people suggest skills, agents do not. */
export async function GET() {
  try {
    const { userId, db } = await requireAccount();
    return ok({ items: await mySuggestions(db, userId) });
  } catch (error) {
    return fail(error, 'Reading your suggestions');
  }
}

export async function POST(request: Request) {
  try {
    const { userId, db } = await requireAccount();
    return ok(await suggestSkill(db, userId, suggestionSchema.parse(await readJson(request, 10_000))), 201);
  } catch (error) {
    return fail(error, 'Suggesting a skill');
  }
}
