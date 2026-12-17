import { fail, ok, readJson, requireGateway } from '@/lib/api-response';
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
    return ok(await applyPush(db, gateway, body));
  } catch (error) {
    return fail(error, 'Saving a gateway’s batch');
  }
}
