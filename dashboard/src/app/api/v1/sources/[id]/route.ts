import { fail, noContent, ok, readJson, requireCaller, requireOwner } from '@/lib/api-response';
import { changeSite } from '@/lib/owner-change';
import { updateWebsiteSourceSchema } from '@/schemas/website-store.schema';
import { getSource, removeSource, updateSource } from '@/services/website-sources.service';
import { copyState } from '@/services/website-changes.service';
import { idParamSchema, updateSourceBodySchema } from '@/shared/website.schema';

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
    // A gateway sweeps as often as it likes, so its copy takes every interval.
    const { state } = await copyState(db, userId);
    const body = (state === 'copy' ? updateSourceBodySchema : updateWebsiteSourceSchema).parse(await readJson(request));
    return ok(await changeSite(db, userId, id, { kind: 'site.update', body }, (tx) => updateSource(tx, userId, id, body, caller)));
  } catch (error) {
    return fail(error, 'Updating a website');
  }
}

/** Removes it; its jobs stay. */
export async function DELETE(request: Request, context: RouteContext<'/api/v1/sources/[id]'>) {
  try {
    const { userId, db } = await requireOwner(request);
    const { id } = idParamSchema.parse(await context.params);
    await changeSite(db, userId, id, { kind: 'site.remove' }, (tx) => removeSource(tx, userId, id));
    return noContent();
  } catch (error) {
    return fail(error, 'Removing a website');
  }
}
