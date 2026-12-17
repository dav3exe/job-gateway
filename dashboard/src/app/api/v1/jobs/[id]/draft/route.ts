import { fail, ok, readJson, requireCaller } from '@/lib/api-response';
import { refuseOnCopy } from '@/services/website-changes.service';
import { saveDraft } from '@/services/website-drafts.service';
import { idParamSchema, saveDraftBodySchema } from '@/shared/website.schema';

/** Saves or replaces the draft; it starts unapproved. */
export async function PUT(request: Request, context: RouteContext<'/api/v1/jobs/[id]/draft'>) {
  try {
    const { userId, db } = await requireCaller(request, 'record');
    const { id } = idParamSchema.parse(await context.params);
    const body = saveDraftBodySchema.parse(await readJson(request));
    await refuseOnCopy(db, userId);
    return ok(await saveDraft(db, userId, id, body));
  } catch (error) {
    return fail(error, 'Saving a draft');
  }
}
