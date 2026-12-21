import { NextResponse, type NextRequest } from 'next/server';
import { ApiError } from '@/lib/api-error';
import { fail } from '@/lib/api-response';
import { db } from '@/lib/db';
import { authMode, databaseUrl } from '@/lib/env';
import { isUnsubscribeToken, unsubscribeQuerySchema } from '@/lib/unsubscribe-token';
import { turnOffEmails } from '@/services/notification-settings.service';

/**
 * Turns one kind of email off from the link in it, with no session (the token proves the link). Mail apps POST here
 * themselves (RFC 8058 one-click); the /unsubscribe page posts here when the owner presses its button. Never on GET:
 * link checkers open every link in an email.
 */
export async function POST(request: NextRequest) {
  try {
    if (authMode() !== 'accounts') throw new ApiError(404, 'NOT_FOUND', 'Not found.');
    const query = unsubscribeQuerySchema.parse(Object.fromEntries(request.nextUrl.searchParams));
    if (!isUnsubscribeToken(query.u, query.k, query.t)) throw new ApiError(400, 'BAD_LINK', 'This link is not valid. Turn emails off on the Agent page instead.');
    await turnOffEmails(db(databaseUrl()), query.u, query.k);
    // The page's own form wants to land on its "done" view; a mail app reads only the status.
    if (request.headers.get('content-type')?.includes('application/x-www-form-urlencoded') && request.nextUrl.searchParams.get('from') === 'page') {
      const done = new URL('/unsubscribe', request.nextUrl);
      done.searchParams.set('done', query.k);
      return NextResponse.redirect(done, 303);
    }
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return fail(error, 'Turning emails off');
  }
}
