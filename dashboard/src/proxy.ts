import { NextResponse, type NextRequest } from 'next/server';
import { contentSecurityPolicy } from './lib/csp';
import { isValidSession, SESSION_COOKIE } from './lib/session-token';

/** An agent's or a gateway's call with its key, on the only places that take one. The routes check the key itself. */
function isKeyCall(path: string, headers: Headers): boolean {
  return (path === '/api/mcp' || path.startsWith('/api/v1/') || path === '/api/sync' || path.startsWith('/api/sync/')) && headers.has('authorization');
}

/** The sign-in page, remembering the page that was asked for (an email's link, say) so sign-in can return to it. */
function loginFor(request: NextRequest): URL {
  const login = new URL('/login', request.url);
  const wanted = `${request.nextUrl.pathname}${request.nextUrl.search}`;
  if (wanted !== '/') login.searchParams.set('next', wanted);
  return login;
}

/**
 * Sets the Content Security Policy with a fresh nonce (Next.js reads it from the request and adds it to its
 * own scripts), and sends signed-out visitors to /login early (API calls get 401). Pages, actions and API routes
 * still verify the session.
 */
export async function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const policy = contentSecurityPolicy(nonce, process.env.NODE_ENV === 'development');
  const path = request.nextUrl.pathname;
  // The sign-in page, Google sign-in's two steps (they check their own signed cookie), the daily renewal a gateway
  // asks for itself (it has no session: its signed token is checked by the route), turning emails off from an
  // email's link (its token is checked by the route), Vercel's daily cron (the route checks CRON_SECRET), and a
  // screenshot sent through attach_application's one-time link (the route checks its signature).
  // The two reading pages linked from the sign-in page (notes for testers, versions) are open too.
  const open =
    path === '/login' ||
    path === '/testers' ||
    path === '/versions' ||
    path === '/api/auth/google/start' ||
    path === '/api/auth/google/callback' ||
    path === '/api/account-links/renew' ||
    path === '/unsubscribe' ||
    path === '/api/notifications/unsubscribe' ||
    path === '/api/cron/daily' ||
    path === '/api/screenshot-uploads' ||
    isKeyCall(path, request.headers);

  let response: NextResponse;
  if (!open && !(await isValidSession(request.cookies.get(SESSION_COOKIE)?.value, process.env.SESSION_SECRET))) {
    // API callers get the error shape, not a sign-in page.
    response = path.startsWith('/api/')
      ? NextResponse.json({ message: 'Sign in first.', code: 'UNAUTHORIZED' }, { status: 401 })
      : NextResponse.redirect(loginFor(request));
  } else {
    const headers = new Headers(request.headers);
    headers.set('x-nonce', nonce);
    headers.set('Content-Security-Policy', policy);
    response = NextResponse.next({ request: { headers } });
  }
  response.headers.set('Content-Security-Policy', policy);
  return response;
}

export const config = {
  // Every page, the sign-in page included; not the notices every gateway reads (open, and answered from the CDN),
  // Next.js assets, the logo, the brand mark and icons (the sign-in page shows them
  // before anyone is signed in), the web app's manifest, its icons and its service worker (browsers fetch them
  // without the session cookie), the link preview images (sites that show a shared link fetch them signed out),
  // Vercel's own /_vercel/ paths (the Web Analytics script and its counts), or link prefetches (they carry no
  // page scripts).
  matcher: [
    {
      source: '/((?!api/notices$|_next/static|_next/image|_vercel/|favicon.ico$|icon.png$|apple-icon.png$|logo.png$|brand/|manifest.webmanifest$|sw.js$|app-icons/|opengraph-image|twitter-image).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
