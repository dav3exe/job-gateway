import { fail, ok, readJson, requireCaller } from '@/lib/api-response';
import { changeJob } from '@/lib/owner-change';
import { setOutcome } from '@/services/website-jobs.service';
import { idParamSchema, setOutcomeBodySchema } from '@/shared/website.schema';

/** How the application went; null takes the answer back. */
export async function PUT(request: Request, context: RouteContext<'/api/v1/jobs/[id]/outcome'>) {
  try {
    const { userId, db, caller } = await requireCaller(request, 'record');
    const { id } = idParamSchema.parse(await context.params);
    const body = setOutcomeBodySchema.parse(await readJson(request));
    const action = { kind: 'job.outcome' as const, body: { outcome: body.outcome, ...(body.at ? { at: body.at.toISOString() } : {}) } };
    return ok(await changeJob(db, userId, id, action, (tx) => setOutcome(tx, userId, id, body, caller), caller));
  } catch (error) {
    return fail(error, 'Recording how an application went');
  }
}
