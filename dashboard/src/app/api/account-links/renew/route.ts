import { ApiError } from '@/lib/api-error';
import { fail, ok } from '@/lib/api-response';
import { db } from '@/lib/db';
import { accountLinkKey, authMode, databaseUrl } from '@/lib/env';
import { renewAccountLink } from '@/services/account-link.service';

/** Far longer than a token is; anything bigger is not one. */
const MAX_TOKEN = 2_000;

/**
 * Called by gateways about once a day, not by browsers: there is no session, the token itself (signed by this
 * site) is the proof. proxy.ts lets this path through for that reason.
 */
export async function POST(request: Request) {
  try {
    if (authMode() !== 'accounts') throw new ApiError(404, 'NOT_FOUND', 'Not found.');
    const key = accountLinkKey();
    if (!key) throw new ApiError(503, 'NOT_SET_UP', 'Account links are not set up on this site yet.');
    const header = request.headers.get('authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';
    if (!token || token.length > MAX_TOKEN) throw new ApiError(401, 'UNAUTHORIZED', 'This account link is not valid.');
    return ok({ token: await renewAccountLink(db(databaseUrl()), key, token) });
  } catch (error) {
    return fail(error, 'Renewing an account link');
  }
}
