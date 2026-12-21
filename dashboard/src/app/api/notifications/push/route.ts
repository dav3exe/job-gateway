import { fail, noContent, readJson, requireAccount } from '@/lib/api-response';
import { pushEndpointBodySchema, pushSubscriptionBodySchema } from '@/schemas/notifications.schema';
import { removePushSubscription, savePushSubscription } from '@/services/notification-settings.service';

/** This browser allowed notifications: keep its push address for the signed-in account. */
export async function POST(request: Request) {
  try {
    const { userId, db } = await requireAccount();
    await savePushSubscription(db, userId, pushSubscriptionBodySchema.parse(await readJson(request)));
    return noContent();
  } catch (error) {
    return fail(error, 'Saving a browser for notifications');
  }
}

/** This browser turned notifications off. */
export async function DELETE(request: Request) {
  try {
    const { userId, db } = await requireAccount();
    await removePushSubscription(db, userId, pushEndpointBodySchema.parse(await readJson(request)).endpoint);
    return noContent();
  } catch (error) {
    return fail(error, 'Removing a browser from notifications');
  }
}
