import { fail, ok, requireAccount } from '@/lib/api-response';
import { SESSION_COOKIE } from '@/lib/session-token';
import { signOutEverywhere } from '@/services/account.service';

/** "Sign out of all devices": ends every session of the signed-in account, this browser's too. */
export async function DELETE() {
  try {
    const { userId, db } = await requireAccount();
    await signOutEverywhere(db, userId);
    const response = ok({ signedOut: true });
    response.cookies.delete(SESSION_COOKIE);
    return response;
  } catch (error) {
    return fail(error, 'Signing out of all devices');
  }
}
