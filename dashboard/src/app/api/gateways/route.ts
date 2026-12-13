import { fail, ok, requireAccount } from '@/lib/api-response';
import { recordGatewaySchema } from '@/schemas/account.schema';
import { listGateways, recordGateway } from '@/services/saved-gateways.service';

/** The signed-in account's gateways, last reached first (at most 50). */
export async function GET() {
  try {
    const { userId, db } = await requireAccount();
    return ok({ items: await listGateways(db, userId) });
  } catch (error) {
    return fail(error, 'Listing gateways');
  }
}

/** A browser of this account paired with, or reached, a gateway: saved, or marked seen now. */
export async function POST(request: Request) {
  try {
    const { userId, db } = await requireAccount();
    const body = recordGatewaySchema.parse(await request.json().catch(() => null));
    return ok(await recordGateway(db, userId, body));
  } catch (error) {
    return fail(error, 'Saving a gateway');
  }
}
