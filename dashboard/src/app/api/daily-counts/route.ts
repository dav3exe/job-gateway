import { ApiError } from '@/lib/api-error';
import { fail, ok, readJson } from '@/lib/api-response';
import { db } from '@/lib/db';
import { accountLinkKey, authMode, databaseUrl } from '@/lib/env';
import { dailyCountsBodySchema } from '@/schemas/daily-counts.schema';
import { saveDailyCounts } from '@/services/daily-counts.service';

/** Far longer than a token is; anything bigger is not one. */
const MAX_TOKEN = 2_000;
const MAX_BODY_CHARS = 1_000;

/**
 * Called by gateways about twice a day, for their owner's daily email (docs/plans/daily-email-desktop.md). No session:
 * the account link's signed token is the proof, as for its renewal, so proxy.ts lets this path through.
 */
export async function POST(request: Request) {
  try {
    if (authMode() !== 'accounts') throw new ApiError(404, 'NOT_FOUND', 'Not found.');
    const key = accountLinkKey();
    if (!key) throw new ApiError(503, 'NOT_SET_UP', 'Account links are not set up on this site yet.');
    const header = request.headers.get('authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';
    if (!token || token.length > MAX_TOKEN) throw new ApiError(401, 'UNAUTHORIZED', 'This account link is not valid.');
    const counts = dailyCountsBodySchema.parse(await readJson(request, MAX_BODY_CHARS));
    return ok(await saveDailyCounts(db(databaseUrl()), key, token, counts));
  } catch (error) {
    return fail(error, 'Saving a gateway’s numbers for the daily email');
  }
}
