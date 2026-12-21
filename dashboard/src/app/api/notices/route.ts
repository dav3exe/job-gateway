import { NextResponse } from 'next/server';
import { ApiError } from '@/lib/api-error';
import { fail } from '@/lib/api-response';
import { db } from '@/lib/db';
import { authMode, databaseUrl } from '@/lib/env';
import { liveNotices } from '@/services/notice.service';

/** Asked for when a gateway calls, never while the site is built (there is no database then). */
export const dynamic = 'force-dynamic';

/**
 * The live notices, for every gateway (A2). Open: the answer is the same for everyone and says nothing about anyone.
 * The CDN keeps it for 30 minutes, so however many gateways ask, the database wakes at most twice an hour for them.
 * Reading a cookie or header here would break that, and proxy.ts leaves this path alone for the same reason.
 */
export async function GET() {
  try {
    if (authMode() !== 'accounts') throw new ApiError(404, 'NOT_FOUND', 'Not found.');
    const notices = await liveNotices(db(databaseUrl()));
    return NextResponse.json({ data: notices }, { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=1800' } });
  } catch (error) {
    return fail(error, 'Reading the notices');
  }
}
