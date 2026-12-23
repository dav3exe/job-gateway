import { fail, ok, readJson, requireAccount } from '@/lib/api-response';
import { SESSION_COOKIE } from '@/lib/session-token';
import { deleteAccountSchema } from '@/schemas/account.schema';
import { deleteAccount, getAccount } from '@/services/account.service';

/** The signed-in account: its email. */
export async function GET() {
  try {
    const { userId, db } = await requireAccount();
    return ok(await getAccount(db, userId));
  } catch (error) {
    return fail(error, 'Reading the account');
  }
}

/** Deletes the signed-in account and everything kept for it, then signs this browser out. */
export async function DELETE(request: Request) {
  try {
    const { userId, db } = await requireAccount();
    deleteAccountSchema.parse(await readJson(request));
    await deleteAccount(db, userId);
    const response = ok({ deleted: true });
    response.cookies.delete(SESSION_COOKIE);
    return response;
  } catch (error) {
    return fail(error, 'Deleting an account');
  }
}
