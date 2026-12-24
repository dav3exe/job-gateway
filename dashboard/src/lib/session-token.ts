import { jwtVerify, SignJWT } from 'jose';

/** Shared by proxy.ts and the server: signs and checks the session token. No Node-only APIs here. */
export const SESSION_COOKIE = 'gw_session';
export const SESSION_DAYS = 7;

/**
 * Who a session belongs to: `owner` when the dashboard runs with one password (AUTH_MODE=password), or
 * `user:<id>` for an account (AUTH_MODE=accounts).
 */
export type SessionSubject = 'owner' | `user:${string}`;

const SUBJECT = /^(owner|user:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

export const isSessionSubject = (value: unknown): value is SessionSubject => typeof value === 'string' && SUBJECT.test(value);

/** The account's id in a `user:<id>` subject, else null. */
export const userIdOf = (subject: SessionSubject): string | null => (subject.startsWith('user:') ? subject.slice(5) : null);

function key(secret: string): Uint8Array {
  return new TextEncoder().encode(secret);
}

export async function signSession(secret: string, subject: SessionSubject): Promise<string> {
  return new SignJWT({ sub: subject })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${String(SESSION_DAYS)}d`)
    .sign(key(secret));
}

/** The subject of a token this dashboard signed, with HS256, not expired, and when it was signed (whole seconds); else null. */
export async function readSession(token: string | undefined, secret: string | undefined): Promise<{ subject: SessionSubject; issuedAt: number } | null> {
  if (!token || !secret) return null;
  try {
    const { payload } = await jwtVerify(token, key(secret), { algorithms: ['HS256'] });
    return isSessionSubject(payload.sub) && typeof payload.iat === 'number' ? { subject: payload.sub, issuedAt: payload.iat } : null;
  } catch {
    return null;
  }
}

/** The subject of a token this dashboard signed, with HS256, not expired; else null. */
export async function sessionSubject(token: string | undefined, secret: string | undefined): Promise<SessionSubject | null> {
  return (await readSession(token, secret))?.subject ?? null;
}

export async function isValidSession(token: string | undefined, secret: string | undefined): Promise<boolean> {
  return (await sessionSubject(token, secret)) !== null;
}
