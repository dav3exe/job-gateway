import { fail, ok, requireOwner } from '@/lib/api-response';
import { changeSite } from '@/lib/owner-change';
import { requestSweep } from '@/services/website-sources.service';
import { idParamSchema } from '@/shared/website.schema';

/** Owner only. Makes it due now, for the agent’s next run. */
export async function POST(request: Request, context: RouteContext<'/api/v1/sources/[id]/sweep'>) {
  try {
    const { userId, db } = await requireOwner(request);
    const { id } = idParamSchema.parse(await context.params);
    return ok(await changeSite(db, userId, id, { kind: 'site.sweep' }, (tx) => requestSweep(tx, userId, id)));
  } catch (error) {
    return fail(error, 'Asking for a sweep');
  }
}
