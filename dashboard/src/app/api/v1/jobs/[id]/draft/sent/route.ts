import { fail, ok, readJson, requireCaller } from '@/lib/api-response';
import { changeJob } from '@/lib/owner-change';
import { refuseOnCopy } from '@/services/website-changes.service';
import { markDraftSent } from '@/services/website-drafts.service';
import { idParamSchema, markDraftSentBodySchema } from '@/shared/website.schema';

/** Marks the approved version sent. */
export async function POST(request: Request, context: RouteContext<'/api/v1/jobs/[id]/draft/sent'>) {
  try {
    const { userId, db, caller } = await requireCaller(request, 'record');
    const { id } = idParamSchema.parse(await context.params);
    const body = markDraftSentBodySchema.parse(await readJson(request));
    if (caller === 'owner') await refuseOnCopy(db, userId);
    return ok(await changeJob(db, userId, id, { kind: 'draft.sent', body }, (tx) => markDraftSent(tx, userId, id, body.version), caller));
  } catch (error) {
    return fail(error, 'Marking a draft sent');
  }
}
