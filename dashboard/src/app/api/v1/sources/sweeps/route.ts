import { fail, ok, requireAccount } from '@/lib/api-response';
import { sweepSummary } from '@/services/website-sources.service';

/** How many websites are due, overdue, paused and so on. */
export async function GET() {
  try {
    const { userId, db } = await requireAccount();
    return ok(await sweepSummary(db, userId));
  } catch (error) {
    return fail(error, 'Counting sweeps');
  }
}
