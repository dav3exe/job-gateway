import { fail, noContent, ok, requireAccount } from '@/lib/api-response';
import { getAgentKey, makeAgentKey, removeAgentKey } from '@/services/agent-key.service';

/** The signed-in account's agent key. Session only: an agent's key cannot make, see or remove keys. */
export async function GET() {
  try {
    const { userId, db } = await requireAccount();
    return ok(await getAgentKey(db, userId));
  } catch (error) {
    return fail(error, 'Reading the agent key');
  }
}

/** Makes a new key and returns it this once; the old one stops working. */
export async function POST() {
  try {
    const { userId, db } = await requireAccount();
    return ok({ key: await makeAgentKey(db, userId) }, 201);
  } catch (error) {
    return fail(error, 'Making an agent key');
  }
}

export async function DELETE() {
  try {
    const { userId, db } = await requireAccount();
    await removeAgentKey(db, userId);
    return noContent();
  } catch (error) {
    return fail(error, 'Removing the agent key');
  }
}
