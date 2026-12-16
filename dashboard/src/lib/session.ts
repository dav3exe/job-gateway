import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { authMode, sessionSecret } from './env';
import { SESSION_COOKIE, SESSION_DAYS, sessionSubject, signSession, userIdOf, type SessionSubject } from './session-token';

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

/** The verified session's subject, or null. A session of the other sign-in mode does not count. */
export async function currentSubject(): Promise<SessionSubject | null> {
  const subject = await sessionSubject((await cookies()).get(SESSION_COOKIE)?.value, sessionSecret());
  if (!subject) return null;
  const accounts = authMode() === 'accounts';
  return accounts === (userIdOf(subject) !== null) ? subject : null;
}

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
