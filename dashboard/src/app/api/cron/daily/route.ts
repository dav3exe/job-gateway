import { timingSafeEqual } from 'node:crypto';
import { ApiError } from '@/lib/api-error';
import { fail, ok } from '@/lib/api-response';
import { db } from '@/lib/db';
import { authMode, databaseUrl } from '@/lib/env';
import { sendDailySummaries } from '@/services/notifications.service';

/** Vercel's cron calls this once a day (vercel.json) with `Authorization: Bearer <CRON_SECRET>`. */
export async function GET(request: Request) {
  try {
    if (authMode() !== 'accounts') throw new ApiError(404, 'NOT_FOUND', 'Not found.');
    const secret = process.env.CRON_SECRET?.trim();
    const given = Buffer.from(request.headers.get('authorization') ?? '');
    const expected = Buffer.from(`Bearer ${secret ?? ''}`);
    if (!secret || secret.length < 16 || given.length !== expected.length || !timingSafeEqual(given, expected)) {
      throw new ApiError(401, 'UNAUTHORIZED', 'Not allowed.');
    }
    return ok(await sendDailySummaries(db(databaseUrl())));
  } catch (error) {
    return fail(error, 'Sending the daily summaries');
  }
}
