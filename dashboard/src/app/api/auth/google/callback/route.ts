import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { welcomeLater } from '@/lib/after-response';
import { ApiError } from '@/lib/api-error';
import { db } from '@/lib/db';
import { authMode, databaseUrl, googleClient, sessionSecret } from '@/lib/env';
import { exchangeCode, verifyIdToken } from '@/lib/google-oidc';
import { callbackUrl, OAUTH_COOKIE, OAUTH_COOKIE_PATH, openPendingSignIn, publicOrigin, safeNext, sameState } from '@/lib/oauth-state';
import { sessionCookie } from '@/lib/session';
import { signInWithGoogle } from '@/services/account.service';
import type { SignInError } from '@/schemas/account.schema';

const returnSchema = z.object({ code: z.string().min(1).max(2048), state: z.string().min(1).max(256) });

/** What failed, for the server log, without dumping objects that may carry request data. */
function describe(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  // The Neon driver reports a failed connection as a WebSocket ErrorEvent.
  if (typeof error === 'object' && error !== null && 'type' in error) return `the database connection failed (${String(error.type)})`;
  return 'an unknown error';
}

function toLogin(request: NextRequest, error: SignInError): NextResponse {
  const response = NextResponse.redirect(new URL(`/login?error=${error}`, publicOrigin(request)));
  response.cookies.set({ name: OAUTH_COOKIE, value: '', path: OAUTH_COOKIE_PATH, maxAge: 0 });
  return response;
}

/**
 * Google sends people back here. Signs them in only when the return matches a sign-in started in this browser
 * (state, from the signed cookie) and Google's ID token checks out (signature, audience, nonce, verified email).
 */
export async function GET(request: NextRequest) {
  if (authMode() !== 'accounts') return NextResponse.json({ message: 'Not found.', code: 'NOT_FOUND' }, { status: 404 });
  const query = request.nextUrl.searchParams;
  // They pressed Cancel on Google's page, or Google refused.
  if (query.has('error')) return toLogin(request, query.get('error') === 'access_denied' ? 'cancelled' : 'google');

  const pending = await openPendingSignIn(request.cookies.get(OAUTH_COOKIE)?.value, sessionSecret());
  const returned = returnSchema.safeParse({ code: query.get('code'), state: query.get('state') });
  if (!pending || !returned.success || !sameState(pending.state, returned.data.state)) return toLogin(request, 'expired');

  try {
    const { clientId, clientSecret } = googleClient();
    const idToken = await exchangeCode({
      code: returned.data.code,
      verifier: pending.verifier,
      clientId,
      clientSecret,
      redirectUri: callbackUrl(publicOrigin(request)),
    });
    const identity = await verifyIdToken(idToken, { clientId, nonce: pending.nonce });
    const { userId, isNew } = await signInWithGoogle(db(databaseUrl()), identity);
    if (isNew) welcomeLater({ id: userId, email: identity.email });

    const response = NextResponse.redirect(new URL(safeNext(pending.next) ?? '/', publicOrigin(request)));
    response.cookies.set(await sessionCookie(`user:${userId}`));
    response.cookies.set({ name: OAUTH_COOKIE, value: '', path: OAUTH_COOKIE_PATH, maxAge: 0 });
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch (error) {
    if (error instanceof ApiError && error.code === 'EMAIL_IN_USE') return toLogin(request, 'email_in_use');
    if (error instanceof ApiError && error.code.startsWith('GOOGLE_')) {
      console.error('Google sign-in refused:', error.message);
      return toLogin(request, 'google');
    }
    console.error('Google sign-in failed:', describe(error));
    return toLogin(request, error instanceof z.ZodError ? 'setup' : 'failed');
  }
}
