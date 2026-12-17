import { fail, ok, readJson, requireCaller } from '@/lib/api-response';
import { refuseOnCopy } from '@/services/website-changes.service';
import { recordCheck } from '@/services/website-sources.service';
import { idParamSchema, sourceCheckBodySchema } from '@/shared/website.schema';

/** A finished search of the website: what it found, or why it could not. */
export async function POST(request: Request, context: RouteContext<'/api/v1/sources/[id]/checks'>) {
  try {
    const { userId, db } = await requireCaller(request);
    const { id } = idParamSchema.parse(await context.params);
    const body = sourceCheckBodySchema.parse(await readJson(request));
    await refuseOnCopy(db, userId);
    return ok(await recordCheck(db, userId, id, body.note, body.needsOwner));
  } catch (error) {
    return fail(error, 'Saving a sweep');
  }
}
