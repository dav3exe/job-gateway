import { z } from 'zod';
import { fail, ok, requireCaller } from '@/lib/api-response';
import { markNoticeRead } from '@/services/notice.service';

const paramsSchema = z.object({ id: z.uuid() });

/** This account's agent read a notice, so it is not listed as unread again. */
export async function POST(request: Request, context: RouteContext<'/api/v1/notices/[id]/read'>) {
  try {
    const { userId, db } = await requireCaller(request, 'record');
    const { id } = paramsSchema.parse(await context.params);
    return ok(await markNoticeRead(db, userId, id));
  } catch (error) {
    return fail(error, 'Marking a notice read');
  }
}
