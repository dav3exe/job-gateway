import { fail, ok, readJson, requireCaller } from '@/lib/api-response';
import { markDraftSent } from '@/services/website-drafts.service';
import { idParamSchema, markDraftSentBodySchema } from '@/shared/website.schema';

/** Marks the approved version sent. */
export async function POST(request: Request, context: RouteContext<'/api/v1/jobs/[id]/draft/sent'>) {
  try {
    const { userId, db } = await requireCaller(request, 'record');
    const { id } = idParamSchema.parse(await context.params);
    const body = markDraftSentBodySchema.parse(await readJson(request));
    return ok(await markDraftSent(db, userId, id, body.version));
  } catch (error) {
    return fail(error, 'Marking a draft sent');
  }
}
