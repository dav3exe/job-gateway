import { signAccountLink } from '@/lib/account-link-token';
import { fail, ok, requireAccount } from '@/lib/api-response';
import { accountLinkKey } from '@/lib/env';
import { recordGatewaySchema } from '@/schemas/account.schema';
import { getAccount } from '@/services/account.service';
import { listGateways, recordGateway } from '@/services/saved-gateways.service';

/** The signed-in account's gateways, last reached first (at most 50). */
export async function GET() {
  try {
    const { userId, db } = await requireAccount();
    const items = await listGateways(db, userId);
    // Every browser without a gateway asks this as it opens, so one whose account was deleted elsewhere is signed out here.
    if (items.length === 0) await getAccount(db, userId);
    return ok({ items });
  } catch (error) {
    return fail(error, 'Listing gateways');
  }
}

/**
 * A browser of this account paired with, or reached, a gateway: saved, or marked seen now. With `link`, also a
 * signed note for that gateway (`accountLink`), which lets its agent work; null where links are not set up.
 */
export async function POST(request: Request) {
  try {
    const { userId, db } = await requireAccount();
    const body = recordGatewaySchema.parse(await request.json().catch(() => null));
    const gateway = await recordGateway(db, userId, body);
    const key = body.link ? accountLinkKey() : null;
    return ok({ ...gateway, accountLink: key ? await signAccountLink(key, { userId, gatewayId: gateway.gatewayId }) : null });
  } catch (error) {
    return fail(error, 'Saving a gateway');
  }
}
