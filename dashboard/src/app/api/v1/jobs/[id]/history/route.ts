import { fail, ok, requireCaller } from '@/lib/api-response';
import { jobHistory } from '@/services/website-jobs.service';
import { idParamSchema } from '@/shared/website.schema';

/** What happened to a job, oldest first. */
export async function GET(request: Request, context: RouteContext<'/api/v1/jobs/[id]/history'>) {
  try {
    const { userId, db } = await requireCaller(request);
    const { id } = idParamSchema.parse(await context.params);
    return ok(await jobHistory(db, userId, id));
  } catch (error) {
    return fail(error, 'Reading a job’s history');
  }
}
