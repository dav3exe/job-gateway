import { accountDeleted, ApiError } from '@/lib/api-error';
import { deleteBlobs } from '@/lib/blob-store';
import { isUniqueViolation, type Db } from '@/lib/db';
import type { GoogleIdentity } from '@/lib/google-oidc';
import type { AccountDto } from '@/schemas/account.schema';
import { screenshotPaths } from './screenshots.service';

/**
 * Signs in with a checked Google identity: the account is found by Google's id (`sub`), never by email, and
 * made on the first sign-in (`isNew`, for the welcome email). The email is kept up to date. There is no "is this email taken?" check, so the
 * bloom-filter rule has nothing to speed up; the unique indexes are the guard.
 */
export async function signInWithGoogle(db: Db, { sub, email }: GoogleIdentity): Promise<{ userId: string; isNew: boolean }> {
  try {
    const known = await db.user.findUnique({ where: { googleSub: sub }, select: { id: true } });
    const user = await db.user.upsert({
      where: { googleSub: sub },
      create: { googleSub: sub, email },
      update: { email },
      select: { id: true },
    });
    return { userId: user.id, isNew: known === null };
  } catch (error) {
    // Another account already has this email (its Google account changed address, say).
    if (isUniqueViolation(error)) {
      throw new ApiError(409, 'EMAIL_IN_USE', 'Another account here already uses this email.');
    }
    throw error;
  }
}

/** The account behind a session. A session outlives an account deleted in another browser, so it may be gone. */
export async function getAccount(db: Db, userId: string): Promise<AccountDto> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { email: true } });
  if (!user) throw accountDeleted();
  return user;
}

/**
 * Deletes the account and, through the schema's cascades, every row it owns. Its form screenshots are files outside
 * the database, so their paths are read first and the files go last. Its gateways find out at their next check: their
 * link and sync key no longer exist. Deleting an account that is already gone is not an error.
 */
export async function deleteAccount(db: Db, userId: string): Promise<void> {
  const files = await screenshotPaths(db, { job: { userId } });
  await db.user.deleteMany({ where: { id: userId } });
  await deleteBlobs(files);
}
