import { fail, ok, readJson, requireCaller } from '@/lib/api-response';
import { changeJob } from '@/lib/owner-change';
import { getJob, updateJob } from '@/services/website-jobs.service';
import { idParamSchema, updateJobBodySchema } from '@/shared/website.schema';

/** One job (another account’s answers 404, here and below). */
export async function GET(request: Request, context: RouteContext<'/api/v1/jobs/[id]'>) {
  try {
    const { userId, db } = await requireCaller(request);
    const { id } = idParamSchema.parse(await context.params);
    return ok(await getJob(db, userId, id));
  } catch (error) {
    return fail(error, 'Reading a website job');
  }
}

/** Its status, note, kind, contact or extracted fields. */
export async function PATCH(request: Request, context: RouteContext<'/api/v1/jobs/[id]'>) {
  try {
    const { userId, db, caller } = await requireCaller(request, 'record');
    const { id } = idParamSchema.parse(await context.params);
    const body = updateJobBodySchema.parse(await readJson(request));
    return ok(await changeJob(db, userId, id, { kind: 'job.update', body }, (tx) => updateJob(tx, userId, id, body, caller), caller));
  } catch (error) {
    return fail(error, 'Updating a website job');
  }
}
