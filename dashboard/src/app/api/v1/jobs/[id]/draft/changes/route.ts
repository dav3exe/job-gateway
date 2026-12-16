import { fail, ok, readJson, requireOwner } from '@/lib/api-response';
import { requestDraftChanges } from '@/services/website-drafts.service';
import { idParamSchema, requestDraftChangesBodySchema } from '@/shared/website.schema';

/** Owner only. Sends the draft back with what to change. */
export async function POST(request: Request, context: RouteContext<'/api/v1/jobs/[id]/draft/changes'>) {
  try {
    const { userId, db } = await requireOwner(request);
    const { id } = idParamSchema.parse(await context.params);
    const body = requestDraftChangesBodySchema.parse(await readJson(request));
    return ok(await requestDraftChanges(db, userId, id, body.version, body.note));
  } catch (error) {
    return fail(error, 'Sending a draft back');
  }
}
