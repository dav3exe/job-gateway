import { fail, ok, requireAccount } from '@/lib/api-response';
import { requestSweep } from '@/services/website-sources.service';
import { idParamSchema } from '@/shared/website.schema';

/** Owner only. Makes it due now, for the agent’s next run. */
export async function POST(_request: Request, context: RouteContext<'/api/v1/sources/[id]/sweep'>) {
  try {
    const { userId, db } = await requireAccount();
    const { id } = idParamSchema.parse(await context.params);
    return ok(await requestSweep(db, userId, id));
  } catch (error) {
    return fail(error, 'Asking for a sweep');
  }
}
