import { noticeDraftsLater } from '@/lib/after-response';
import { fail, ok, readJson, requireGateway } from '@/lib/api-response';
import { raiseSyncFlag } from '@/lib/sync-flag';
import { applyPush, pullChanges } from '@/services/website-sync.service';
import { syncPushSchema } from '@/shared/sync.schema';

/** Under Vercel's 4.5 MB for one request. */
const MAX_PUSH_CHARS = 3_000_000;

/** What the owner did on the copy that the gateway still has to do. */
export async function GET(request: Request) {
  try {
    const { gateway, db } = await requireGateway(request);
    return ok(await pullChanges(db, gateway));
  } catch (error) {
    return fail(error, 'Reading changes for a gateway');
  }
}

/** A batch of the gateway's website data, and what became of the changes it took. */
export async function POST(request: Request) {
  try {
    const { gateway, db } = await requireGateway(request);
    const body = syncPushSchema.parse(await readJson(request, MAX_PUSH_CHARS));
    const { kept, ...result } = await applyPush(db, gateway, body);
    if (kept > 0) raiseSyncFlag(gateway.userId);
    // Drafts the gateway's agent wrote reach the copy here; a phone hears about them like a hosted agent's.
    noticeDraftsLater(gateway.userId, { settle: false });
    return ok(result);
  } catch (error) {
    return fail(error, 'Saving a gateway’s batch');
  }
}
