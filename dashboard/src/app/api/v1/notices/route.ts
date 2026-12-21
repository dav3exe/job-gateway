import { z } from 'zod';
import { fail, ok, requireCaller } from '@/lib/api-response';
import { noticesForAgent } from '@/services/notice.service';
import { booleanString } from '@/shared/website.schema';

const querySchema = z.object({ unread: booleanString.optional() });

/** The live notices from the Job Gateway team for this account's agent; unread=false gives the ones already read too. */
export async function GET(request: Request) {
  try {
    const { userId, db } = await requireCaller(request, 'record');
    const { unread } = querySchema.parse(Object.fromEntries(new URL(request.url).searchParams));
    return ok(await noticesForAgent(db, userId, { unread: unread ?? true }));
  } catch (error) {
    return fail(error, 'Reading notices');
  }
}
