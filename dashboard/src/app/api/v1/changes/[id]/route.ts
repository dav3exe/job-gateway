import { fail, noContent, requireOwner } from '@/lib/api-response';
import { dismissChange } from '@/services/website-changes.service';
import { idParamSchema } from '@/shared/website.schema';

/** Owner only. Clears a refused change once read. */
export async function DELETE(request: Request, context: RouteContext<'/api/v1/changes/[id]'>) {
  try {
    const { userId, db } = await requireOwner(request);
    const { id } = idParamSchema.parse(await context.params);
    await dismissChange(db, userId, id);
    return noContent();
  } catch (error) {
    return fail(error, 'Clearing a change');
  }
}
