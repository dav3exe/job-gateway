import 'server-only';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { cache } from 'react';
import { db } from './db';
import { adminEmails, authMode, databaseUrl, normalEmail, sessionSecret } from './env';
import { sessionStillCounts } from '@/services/account.service';
import { readSession, SESSION_COOKIE, SESSION_DAYS, signSession, userIdOf, type SessionSubject } from './session-token';

/** The session cookie: its name, signed token and options, for `cookies().set` or a response's cookies. */
export async function sessionCookie(subject: SessionSubject) {
  return {
    name: SESSION_COOKIE,
    value: await signSession(sessionSecret(), subject),
    httpOnly: true,
    sameSite: 'lax' as const,
    // The hosted dashboard (accounts) is https. Run on this computer it is plain http on 127.0.0.1, where
    // browsers drop `secure` cookies.
    secure: authMode() === 'accounts' && process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  };
}

export async function createSession(subject: SessionSubject): Promise<void> {
  (await cookies()).set(await sessionCookie(subject));
}

export async function deleteSession(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}

/**
 * The verified session's subject, or null. A session of the other sign-in mode does not count, nor an account's
 * session signed before it chose "Sign out of all devices". Looked up once per request.
 */
export const currentSubject = cache(async (): Promise<SessionSubject | null> => {
  const session = await readSession((await cookies()).get(SESSION_COOKIE)?.value, sessionSecret());
  if (!session) return null;
  const userId = userIdOf(session.subject);
  if ((authMode() === 'accounts') !== (userId !== null)) return null;
  if (userId && !(await sessionStillCounts(db(databaseUrl()), userId, session.issuedAt))) return null;
  return session.subject;
});

/**
 * The real access check (proxy.ts only redirects early). Every page, Server Action and Route Handler
 * that needs a signed-in person calls this first.
 */
export async function requireSession(): Promise<SessionSubject> {
  const subject = await currentSubject();
  if (!subject) redirect('/login');
  return subject;
}

/** The signed-in account's id, for API routes; null when signed out or not in accounts mode. */
export async function currentUserId(): Promise<string | null> {
  const subject = await currentSubject();
  return subject ? userIdOf(subject) : null;
}

export interface Admin {
  userId: string;
  email: string;
}

/**
 * The signed-in account when its email is in ADMIN_EMAILS, else null. The email comes from the accounts
 * database, where each Google sign-in keeps it up to date, never from the browser. Looked up once per request.
 */
const currentAdmin = cache(async (): Promise<Admin | null> => {
  const emails = adminEmails();
  // Nobody can be an admin: no need to ask the database.
  if (emails.size === 0) return null;
  const userId = await currentUserId();
  if (!userId) return null;
  const user = await db(databaseUrl()).user.findUnique({ where: { id: userId }, select: { email: true } });
  return user && emails.has(normalEmail(user.email)) ? { userId, email: user.email } : null;
});

/**
 * The admin check. Every admin page, layout, Server Action and Route Handler calls this first. Signed out goes
 * to sign-in; anyone else who is not an admin gets the same 404 as an address that does not exist, so the admin
 * area does not show that it is there. With one password (AUTH_MODE=password) there is no admin area.
 */
export async function requireAdmin(): Promise<Admin> {
  await requireSession();
  const admin = await currentAdmin();
  if (!admin) notFound();
  return admin;
}

/** Whether to show the Admin link. Only for what is shown: access is always checked with requireAdmin. */
export async function isAdmin(): Promise<boolean> {
  try {
    return (await currentAdmin()) !== null;
  } catch (error) {
    // The rest of the dashboard works without the accounts database, so a failed lookup only hides the link.
    console.error('Checking for an admin failed:', error instanceof Error ? error.name : 'an unknown error');
    return false;
  }
}
