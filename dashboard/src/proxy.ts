import { NextResponse, type NextRequest } from 'next/server';
import { contentSecurityPolicy } from './lib/csp';
import { publicOrigin } from './lib/oauth-state';
import { isValidSession, SESSION_COOKIE } from './lib/session-token';
import { isCrossSiteWrite, oldAddressRedirect } from './lib/site-address';
import { isAdminArea, MAINTENANCE_PATH, MAINTENANCE_RETRY_AFTER, maintenanceFromSite, maintenanceOn, openDuringMaintenance } from './lib/maintenance';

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

/** Google sign-in that comes back to the admin page that was asked for. */
function adminSignIn(request: NextRequest): URL {
  const start = new URL('/api/auth/google/start', request.url);
  start.searchParams.set('next', `${request.nextUrl.pathname}${request.nextUrl.search}`);
  return start;
}

/**
 * Moves pages on the old address to the main one, refuses API changes another site's page asks for with this
 * site's cookie, sets the Content Security Policy with a fresh nonce (Next.js reads it from the request and adds it
 * to its own scripts), and sends signed-out visitors to /login early (API calls get 401). Pages, actions and API
 * routes still verify the session.
 */
export async function proxy(request: NextRequest) {
  // A page on the old address moves to the main one (lib/site-address.ts); its /api/ routes keep answering there.
  const moveTo = oldAddressRedirect(request.nextUrl, request.headers.get('x-forwarded-host') ?? request.headers.get('host'), request.method);
  if (moveTo) return NextResponse.redirect(moveTo, 308);
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const policy = contentSecurityPolicy(nonce, process.env.NODE_ENV === 'development');
  const path = request.nextUrl.pathname;
  // The sign-in page, Google sign-in's two steps (they check their own signed cookie), the daily renewal a gateway
  // asks for itself and its numbers for the daily email (it has no session: its signed token is checked by the route), turning emails off from an
  // email's link (its token is checked by the route), Vercel's daily cron (the route checks CRON_SECRET), and a
  // screenshot sent through attach_application's one-time link (the route checks its signature).
  // The three reading pages linked from the sign-in page (notes for testers, versions, privacy) are open too, and so
  // is the maintenance page.
  const open =
    path === '/login' ||
    path === '/testers' ||
    path === '/versions' ||
    path === '/privacy' ||
    path === MAINTENANCE_PATH ||
    path === '/api/auth/google/start' ||
    path === '/api/auth/google/callback' ||
    path === '/api/account-links/renew' ||
    path === '/api/daily-counts' ||
    path === '/unsubscribe' ||
    path === '/api/notifications/unsubscribe' ||
    path === '/api/cron/daily' ||
    path === '/api/screenshot-uploads' ||
    isKeyCall(path, request.headers);

  let response: NextResponse;
  // Maintenance (lib/maintenance.ts): everything but the admin area and sign-in shows the maintenance page or, for
  // API calls, a 503. No session needed for that. Asked only when the path is not open anyway, to save the check.
  if (!openDuringMaintenance(path) && (maintenanceOn() || (await maintenanceFromSite(request.nextUrl.origin)))) {
    if (path.startsWith('/api/')) {
      response = NextResponse.json({ message: 'Job Gateway is under maintenance. Try again later.', code: 'MAINTENANCE' }, { status: 503 });
    } else {
      const headers = new Headers(request.headers);
      headers.set('x-nonce', nonce);
      headers.set('Content-Security-Policy', policy);
      const page = request.nextUrl.clone();
      page.pathname = MAINTENANCE_PATH;
      page.search = '';
      response = NextResponse.rewrite(page, { request: { headers } });
    }
    response.headers.set('Retry-After', MAINTENANCE_RETRY_AFTER);
    response.headers.set('Cache-Control', 'no-store');
  } else if (!isKeyCall(path, request.headers) && isCrossSiteWrite(request.method, path, request.headers.get('origin'), publicOrigin(request))) {
    response = NextResponse.json({ message: 'This request came from another site, so it was refused.', code: 'FORBIDDEN' }, { status: 403 });
  } else if (!open && !(await isValidSession(request.cookies.get(SESSION_COOKIE)?.value, process.env.SESSION_SECRET))) {
    // API callers get the error shape, not a sign-in page. A signed-out visit to the admin area during maintenance goes
    // straight to Google sign-in, coming back to the same page: the sign-in page is the maintenance page then, and it
    // offers no sign-in. Anyone who is not an admin still gets the admin area's 404 after signing in.
    if (path.startsWith('/api/')) {
      response = NextResponse.json({ message: 'Sign in first.', code: 'UNAUTHORIZED' }, { status: 401 });
    } else if (isAdminArea(path) && (maintenanceOn() || (await maintenanceFromSite(request.nextUrl.origin)))) {
      response = NextResponse.redirect(adminSignIn(request));
    } else {
      response = NextResponse.redirect(loginFor(request));
    }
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
  // Every page, the sign-in page included; not the notices every gateway reads (open, and answered from the CDN), nor
  // whether maintenance mode is on (open; proxy.ts itself asks it),
  // Next.js assets, the logo, the brand mark and icons (the sign-in page shows them
  // before anyone is signed in), the web app's manifest, its icons and its service worker (browsers fetch them
  // without the session cookie), the link preview images (sites that show a shared link fetch them signed out),
  // Vercel's own /_vercel/ paths (the Web Analytics script and its counts), or link prefetches (they carry no
  // page scripts).
  matcher: [
    {
      source: '/((?!api/notices$|api/maintenance$|_next/static|_next/image|_vercel/|favicon.ico$|icon.png$|apple-icon.png$|logo.png$|brand/|manifest.webmanifest$|sw.js$|app-icons/|opengraph-image|twitter-image).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
