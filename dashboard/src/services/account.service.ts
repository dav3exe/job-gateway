import { ApiError } from '@/lib/api-error';
import { isUniqueViolation, type Db } from '@/lib/db';
import type { GoogleIdentity } from '@/lib/google-oidc';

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
