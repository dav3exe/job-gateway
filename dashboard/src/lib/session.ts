import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { sessionSecret } from './env';
import { isValidSession, SESSION_COOKIE, SESSION_DAYS, signSession } from './session-token';

export async function createSession(): Promise<void> {
  const token = await signSession(sessionSecret());
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    // The dashboard is served over plain http on 127.0.0.1 only; browsers drop `secure` cookies on http.
    secure: false,
    path: '/',
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  });
}

export async function deleteSession(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}

/**
 * The real access check (proxy.ts only redirects early). Every page, Server Action and Route Handler
 * that touches gateway data calls this first.
 */
export async function requireSession(): Promise<void> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!(await isValidSession(token, sessionSecret()))) redirect('/login');
}
