import { fail, ok, readJson, requireAccount } from '@/lib/api-response';
import { notificationSettingsBodySchema } from '@/schemas/notifications.schema';
import { getNotificationSettings, setEmailSettings } from '@/services/notification-settings.service';

/** The signed-in owner's notification settings. */
export async function GET() {
  try {
    const { userId, db } = await requireAccount();
    return ok(await getNotificationSettings(db, userId));
  } catch (error) {
    return fail(error, 'Reading notification settings');
  }
}

/** Turns the draft emails, the daily summary or news and updates on or off. */
export async function PATCH(request: Request) {
  try {
    const { userId, db } = await requireAccount();
    const body = notificationSettingsBodySchema.parse(await readJson(request));
    return ok(await setEmailSettings(db, userId, body));
  } catch (error) {
    return fail(error, 'Changing notification settings');
  }
}
