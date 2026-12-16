import { fail, ok, readJson, requireOwner } from '@/lib/api-response';
import { approveDraft } from '@/services/website-drafts.service';
import { approveDraftBodySchema, idParamSchema } from '@/shared/website.schema';

/** Owner only. 409 when the draft changed since the owner saw it. */
export async function POST(request: Request, context: RouteContext<'/api/v1/jobs/[id]/draft/approve'>) {
  try {
    const { userId, db } = await requireOwner(request);
    const { id } = idParamSchema.parse(await context.params);
    const body = approveDraftBodySchema.parse(await readJson(request));
    return ok(await approveDraft(db, userId, id, body));
  } catch (error) {
    return fail(error, 'Approving a draft');
  }
}
