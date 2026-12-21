import { fail, ok, requireCaller } from '@/lib/api-response';
import { sweepSummary } from '@/services/website-sources.service';

/** How many websites are due, overdue, paused and so on. */
export async function GET(request: Request) {
  try {
    const { userId, db } = await requireCaller(request);
    return ok(await sweepSummary(db, userId));
  } catch (error) {
    return fail(error, 'Counting sweeps');
  }
}
