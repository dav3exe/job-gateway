import { fail, ok, requireAccount } from '@/lib/api-response';
import { getInstructions } from '@/services/website-instructions.service';

/** The owner’s instructions for the agent, from general to specific. */
export async function GET() {
  try {
    const { userId, db } = await requireAccount();
    return ok(await getInstructions(db, userId));
  } catch (error) {
    return fail(error, 'Reading instructions');
  }
}
