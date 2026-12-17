import { fail, ok, requireGateway } from '@/lib/api-response';
import { exportPage } from '@/services/website-sync.service';
import { paginationSchema } from '@/shared/website.schema';

/** The first sync: what the account already had here, a page at a time. */
export async function GET(request: Request) {
  try {
    const { gateway, db } = await requireGateway(request);
    const cursor = paginationSchema.cursor.parse(new URL(request.url).searchParams.get('cursor') ?? undefined);
    return ok(await exportPage(db, gateway, cursor));
  } catch (error) {
    return fail(error, 'Reading the copy for a first sync');
  }
}
