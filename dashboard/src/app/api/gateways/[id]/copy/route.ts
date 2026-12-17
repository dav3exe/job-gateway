import { fail, noContent, ok, requireAccount } from '@/lib/api-response';
import { gatewayIdParamSchema } from '@/schemas/account.schema';
import { stopCopy } from '@/services/saved-gateways.service';
import { makeSyncKey } from '@/services/sync-key.service';

/** The owner said yes to a copy: a key for the browser to hand to the gateway, shown this once. */
export async function POST(_request: Request, context: RouteContext<'/api/gateways/[id]/copy'>) {
  try {
    const { userId, db } = await requireAccount();
    const { id } = gatewayIdParamSchema.parse(await context.params);
    return ok({ key: await makeSyncKey(db, userId, id) }, 201);
  } catch (error) {
    return fail(error, 'Starting a copy');
  }
}

/** Stops the copy and deletes it here; the gateway keeps its data. */
export async function DELETE(_request: Request, context: RouteContext<'/api/gateways/[id]/copy'>) {
  try {
    const { userId, db } = await requireAccount();
    const { id } = gatewayIdParamSchema.parse(await context.params);
    await stopCopy(db, userId, id);
    return noContent();
  } catch (error) {
    return fail(error, 'Stopping a copy');
  }
}
