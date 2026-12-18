import { NextResponse, type NextRequest } from 'next/server';
import { authMode, googleClient, sessionSecret } from '@/lib/env';
import { authorizationUrl, codeChallenge, randomToken } from '@/lib/google-oidc';
import { callbackUrl, OAUTH_COOKIE, OAUTH_COOKIE_PATH, OAUTH_MINUTES, publicOrigin, safeNext, sealPendingSignIn } from '@/lib/oauth-state';

/** "Continue with Google": remembers this sign-in in a short-lived cookie, then goes to Google. */
export async function GET(request: NextRequest) {
  if (authMode() !== 'accounts') return NextResponse.json({ message: 'Not found.', code: 'NOT_FOUND' }, { status: 404 });
  try {
    const { clientId } = googleClient();
    // The page the visitor wanted (an email's link, say), to land on after Google.
    const pending = { state: randomToken(), verifier: randomToken(), nonce: randomToken(), next: safeNext(request.nextUrl.searchParams.get('next')) };
    const response = NextResponse.redirect(
      authorizationUrl({
        clientId,
        redirectUri: callbackUrl(publicOrigin(request)),
        state: pending.state,
        nonce: pending.nonce,
        challenge: await codeChallenge(pending.verifier),
      }),
    );
    response.cookies.set(OAUTH_COOKIE, await sealPendingSignIn(pending, sessionSecret()), {
      httpOnly: true,
      // Google's return is a top-level GET from another site; lax cookies go along with it.
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: OAUTH_COOKIE_PATH,
      maxAge: OAUTH_MINUTES * 60,
    });
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch (error) {
    console.error('Starting Google sign-in failed:', error instanceof Error ? `${error.name}: ${error.message}` : 'an unknown error');
    return NextResponse.redirect(new URL('/login?error=setup', publicOrigin(request)));
  }
}
