import { fail, noContent, requireAccount } from '@/lib/api-response';
import { gatewayIdParamSchema } from '@/schemas/account.schema';
import { removeGateway } from '@/services/saved-gateways.service';

/** Forgets one of the account's gateways (another account's answers 404). */
export async function DELETE(_request: Request, context: RouteContext<'/api/gateways/[id]'>) {
  try {
    const { userId, db } = await requireAccount();
    const { id } = gatewayIdParamSchema.parse(await context.params);
    await removeGateway(db, userId, id);
    return noContent();
  } catch (error) {
    return fail(error, 'Removing a gateway');
  }
}
