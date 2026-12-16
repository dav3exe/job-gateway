import { fail, ok, requireCaller } from '@/lib/api-response';
import { jobSummary } from '@/services/website-jobs.service';
import { summaryQuerySchema } from '@/shared/website.schema';

/** Counts per status, and drafts waiting. */
export async function GET(request: Request) {
  try {
    const { userId, db } = await requireCaller(request);
    const { kind, since } = summaryQuerySchema.parse(Object.fromEntries(new URL(request.url).searchParams));
    return ok(await jobSummary(db, userId, kind, since));
  } catch (error) {
    return fail(error, 'Counting website jobs');
  }
}
