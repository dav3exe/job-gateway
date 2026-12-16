import { fail, ok, requireCaller } from '@/lib/api-response';
import { getInstructions } from '@/services/website-instructions.service';

/** The owner’s instructions for the agent, from general to specific. */
export async function GET(request: Request) {
  try {
    const { userId, db } = await requireCaller(request);
    return ok(await getInstructions(db, userId));
  } catch (error) {
    return fail(error, 'Reading instructions');
  }
}
