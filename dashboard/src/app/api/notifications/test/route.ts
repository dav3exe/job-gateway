import { ApiError } from '@/lib/api-error';
import { fail, ok, requireAccount } from '@/lib/api-response';
import { canNotify, sendTestNotice } from '@/services/notifications.service';

/** Sends a test email and push to the signed-in owner, at most once a minute. */
export async function POST() {
  try {
    const { userId, db } = await requireAccount();
    if (!canNotify()) throw new ApiError(503, 'NOT_SET_UP', 'Notifications are not set up on this site yet.');
    const sent = await sendTestNotice(db, userId);
    if (!sent) throw new ApiError(429, 'TOO_SOON', 'A test went out less than a minute ago. Try again in a minute.');
    return ok(sent);
  } catch (error) {
    return fail(error, 'Sending a test notification');
  }
}
