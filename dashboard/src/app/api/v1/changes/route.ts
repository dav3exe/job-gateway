import { fail, ok, requireOwner } from '@/lib/api-response';
import { listChanges } from '@/services/website-changes.service';

/** Owner only. What still waits for the gateway, and what it refused and why. */
export async function GET(request: Request) {
  try {
    const { userId, db } = await requireOwner(request);
    return ok(await listChanges(db, userId));
  } catch (error) {
    return fail(error, 'Listing changes');
  }
}
