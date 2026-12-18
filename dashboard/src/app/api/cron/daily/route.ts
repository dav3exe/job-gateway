import { timingSafeEqual } from 'node:crypto';
import { ApiError } from '@/lib/api-error';
import { fail, ok } from '@/lib/api-response';
import { db } from '@/lib/db';
import { authMode, databaseUrl } from '@/lib/env';
import { sendAnnouncements } from '@/services/announcements.service';
import { EMAILS_PER_RUN, sendDailySummaries } from '@/services/notifications.service';
import { sweepScreenshots } from '@/services/screenshots.service';

/**
 * Vercel's cron calls this once a day (vercel.json) with `Authorization: Bearer <CRON_SECRET>`: the daily summaries,
 * then the newest news and updates email to as many more people as the day's emails allow, then the screenshots past
 * keeping. A clean-up failure is logged and never stops the emails.
 */
export async function GET(request: Request) {
  try {
    if (authMode() !== 'accounts') throw new ApiError(404, 'NOT_FOUND', 'Not found.');
    const secret = process.env.CRON_SECRET?.trim();
    const given = Buffer.from(request.headers.get('authorization') ?? '');
    const expected = Buffer.from(`Bearer ${secret ?? ''}`);
    if (!secret || secret.length < 16 || given.length !== expected.length || !timingSafeEqual(given, expected)) {
      throw new ApiError(401, 'UNAUTHORIZED', 'Not allowed.');
    }
    const accounts = db(databaseUrl());
    const summaries = await sendDailySummaries(accounts);
    // News and updates take what is left of the day's emails after the summaries.
    const news = await sendAnnouncements(accounts, EMAILS_PER_RUN - summaries.told);
    const screenshots = await sweepScreenshots(accounts).catch((error: unknown) => {
      console.error('Could not clean up screenshots', error);
      return null;
    });
    return ok({ ...summaries, news, screenshots });
  } catch (error) {
    return fail(error, 'Sending the daily summaries');
  }
}
