import { fail, noContent, ok, readJson, requireCaller, requireOwner } from '@/lib/api-response';
import { updateWebsiteSourceSchema } from '@/schemas/website-store.schema';
import { getSource, removeSource, updateSource } from '@/services/website-sources.service';
import { idParamSchema } from '@/shared/website.schema';

/** One website (another account’s answers 404, here and below). */
export async function GET(request: Request, context: RouteContext<'/api/v1/sources/[id]'>) {
  try {
    const { userId, db } = await requireCaller(request);
    const { id } = idParamSchema.parse(await context.params);
    return ok(await getSource(db, userId, id));
  } catch (error) {
    return fail(error, 'Reading a website');
  }
}

/** Its name, search, instructions, send setting or sweep interval (12 or 24 hours). */
export async function PATCH(request: Request, context: RouteContext<'/api/v1/sources/[id]'>) {
  try {
    const { userId, db, caller } = await requireCaller(request);
    const { id } = idParamSchema.parse(await context.params);
    const body = updateWebsiteSourceSchema.parse(await readJson(request));
    return ok(await updateSource(db, userId, id, body, caller));
  } catch (error) {
    return fail(error, 'Updating a website');
  }
}

/** Removes it; its jobs stay. */
export async function DELETE(request: Request, context: RouteContext<'/api/v1/sources/[id]'>) {
  try {
    const { userId, db } = await requireOwner(request);
    const { id } = idParamSchema.parse(await context.params);
    await removeSource(db, userId, id);
    return noContent();
  } catch (error) {
    return fail(error, 'Removing a website');
  }
}
