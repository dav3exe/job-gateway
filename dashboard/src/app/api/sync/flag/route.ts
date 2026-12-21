import { fail, ok } from '@/lib/api-response';
import { readSyncFlag } from '@/lib/sync-flag';
import { bearerToken } from '@/services/agent-key.service';
import { accountOfKey } from '@/services/sync-key.service';

/** Asked by gateways every few minutes, so it must never touch the database: the key's signature says whose it is. */
export async function GET(request: Request) {
  try {
    return ok({ flag: await readSyncFlag(accountOfKey(bearerToken(request.headers.get('authorization') ?? ''))) });
  } catch (error) {
    return fail(error, 'Reading the sync flag');
  }
}
