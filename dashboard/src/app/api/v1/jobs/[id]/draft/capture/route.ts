import { fail, ok, readJson, requireCaller } from '@/lib/api-response';
import { refuseOnCopy } from '@/services/website-changes.service';
import { attachCapture } from '@/services/website-drafts.service';
import { captureBodySchema, idParamSchema } from '@/shared/website.schema';

/** What was entered in a website’s application form, for the current draft. */
export async function PUT(request: Request, context: RouteContext<'/api/v1/jobs/[id]/draft/capture'>) {
  try {
    const { userId, db } = await requireCaller(request, 'record');
    const { id } = idParamSchema.parse(await context.params);
    const body = captureBodySchema.parse(await readJson(request));
    await refuseOnCopy(db, userId);
    return ok(await attachCapture(db, userId, id, body));
  } catch (error) {
    return fail(error, 'Attaching a filled form');
  }
}
