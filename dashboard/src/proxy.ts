import { NextResponse, type NextRequest } from 'next/server';
import { isValidSession, SESSION_COOKIE } from './lib/session-token';

/** Optimistic check: send signed-out visitors to /login early. Pages and actions still verify the session. */
export async function proxy(request: NextRequest) {
  const valid = await isValidSession(request.cookies.get(SESSION_COOKIE)?.value, process.env.SESSION_SECRET);
  if (!valid) return NextResponse.redirect(new URL('/login', request.url));
  return NextResponse.next();
}

export const config = {
  // Everything except the sign-in page and Next.js assets.
  matcher: ['/((?!login|_next/static|_next/image|favicon.ico).*)'],
};
