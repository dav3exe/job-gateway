import { fail, ok, requireAccount } from '@/lib/api-response';
import { publishedSkills } from '@/services/skill.service';

/** The published skills, for any signed-in account. Session only: agents get a skill through its owner (S2). */
export async function GET() {
  try {
    const { db } = await requireAccount();
    return ok(await publishedSkills(db));
  } catch (error) {
    return fail(error, 'Reading the skills');
  }
}
