import { noticeDraftsLater } from '@/lib/after-response';
import { fail, ok, readJson, requireCaller } from '@/lib/api-response';
import { changeJob } from '@/lib/owner-change';
import { refuseOnCopy } from '@/services/website-changes.service';
import { saveDraft } from '@/services/website-drafts.service';
import { idParamSchema, saveDraftBodySchema } from '@/shared/website.schema';

/** Saves or replaces the draft; it starts unapproved. */
export async function PUT(request: Request, context: RouteContext<'/api/v1/jobs/[id]/draft'>) {
  try {
    const { userId, db, caller } = await requireCaller(request, 'record');
    const { id } = idParamSchema.parse(await context.params);
    const body = saveDraftBodySchema.parse(await readJson(request));
    if (caller === 'owner') await refuseOnCopy(db, userId);
    // The version was checked here; the gateway counts its own, and an older app refuses a field it does not know.
    const job = await changeJob(db, userId, id, { kind: 'draft.save', body: { ...body, version: undefined } }, (tx) => saveDraft(tx, userId, id, body), caller);
    if (caller !== 'owner' && body.status === 'pending') noticeDraftsLater(userId, { settle: true });
    return ok(job);
  } catch (error) {
    return fail(error, 'Saving a draft');
  }
}
