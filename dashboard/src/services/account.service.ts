import bcrypt from 'bcryptjs';
import { ApiError } from '@/lib/api-error';
import { isUniqueViolation, type Db } from '@/lib/db';
import type { SignInValues, SignUpValues } from '@/schemas/account.schema';

const BCRYPT_COST = 12;
/** Compared against when no account has the email, so a missing account takes as long as a wrong password. */
const NO_ACCOUNT_HASH = bcrypt.hashSync('no account has this email', BCRYPT_COST);

/**
 * There is no "is this email taken?" check: sign-up simply tries the insert and the unique index on email is
 * the guard. (A bloom filter is the house rule for availability checks; with none to speed up, it is not used.)
 */
export async function signUp(db: Db, { email, password }: SignUpValues): Promise<{ userId: string }> {
  const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
  try {
    const user = await db.user.create({ data: { email, passwordHash }, select: { id: true } });
    return { userId: user.id };
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ApiError(409, 'EMAIL_TAKEN', 'This email cannot be used for a new account. If it is yours, sign in instead.');
    }
    throw error;
  }
}

/** The same answer for a missing account and a wrong password, so sign-in does not reveal who has an account. */
export async function signIn(db: Db, { email, password }: SignInValues): Promise<{ userId: string }> {
  const user = await db.user.findUnique({ where: { email }, select: { id: true, passwordHash: true } });
  const matches = await bcrypt.compare(password, user?.passwordHash ?? NO_ACCOUNT_HASH);
  if (!user || !matches) throw new ApiError(401, 'INVALID_CREDENTIALS', 'That email and password do not match an account.');
  return { userId: user.id };
}
