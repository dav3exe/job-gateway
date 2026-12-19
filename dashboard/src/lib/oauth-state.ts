import { jwtVerify, SignJWT } from 'jose';
import { z } from 'zod';

/**
 * What a Google sign-in must come back with, kept in a short-lived httpOnly cookie between leaving for Google and
 * returning: the `state` (proves the return belongs to a sign-in started here), the PKCE verifier and the nonce.
 * Signed with the session secret so it cannot be made up; never readable by page scripts.
 */
export const OAUTH_COOKIE = 'gw_oauth';
/** Only sent to the callback. */
export const OAUTH_COOKIE_PATH = '/api/auth/google';
export const OAUTH_MINUTES = 10;

/**
 * The address the browser used, from the Host headers (Vercel sets x-forwarded-host). Route handlers' own
 * `request.url` can name the server's hostname instead (localhost for 127.0.0.1), and the pending sign-in cookie
 * only comes back to the host that set it. A made-up Host only changes the redirect URI sent to Google, which
 * Google refuses unless it is registered on the OAuth client.
 */
export function publicOrigin(request: { headers: Headers; nextUrl: URL }): string {
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  const proto = request.headers.get('x-forwarded-proto') ?? request.nextUrl.protocol.replace(':', '');
  if (!host || !/^[\w.-]+(:\d+)?$/.test(host) || !/^https?$/.test(proto)) return request.nextUrl.origin;
  return `${proto}://${host}`;
}

/** Where Google sends people back: must be listed exactly in the OAuth client's authorised redirect URIs. */
export const callbackUrl = (origin: string): string => `${origin}${OAUTH_COOKIE_PATH}/callback`;

/**
 * Where to go after signing in: a page of this site only (a path, never `//host` or `/\\host`, which browsers read
 * as another site), and not the sign-in page or an API route. Anything else is null and the visitor lands on Home.
 */
export function safeNext(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 500 || !/^\/(?![/\\])/.test(value) || /[\u0000-\u001f\\]/.test(value)) return null;
  return /^\/(login|api\/)/.test(value) ? null : value;
}

const pendingSchema = z.object({ state: z.string().min(20), verifier: z.string().min(43), nonce: z.string().min(20), next: z.string().nullish() });

export type PendingSignIn = z.infer<typeof pendingSchema>;

const key = (secret: string) => new TextEncoder().encode(secret);

export async function sealPendingSignIn(pending: PendingSignIn, secret: string): Promise<string> {
  return new SignJWT({ ...pending, purpose: 'google-sign-in' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${String(OAUTH_MINUTES)}m`)
    .sign(key(secret));
}

/** The pending sign-in, or null when the cookie is missing, made up, expired or for something else. */
export async function openPendingSignIn(token: string | undefined, secret: string): Promise<PendingSignIn | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(secret), { algorithms: ['HS256'] });
    if (payload.purpose !== 'google-sign-in') return null;
    const parsed = pendingSchema.safeParse(payload);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Constant-time comparison for the returned state. */
export function sameState(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  return diff === 0;
}
