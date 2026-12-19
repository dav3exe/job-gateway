import { NextResponse } from 'next/server';
import { fail, requireAccount } from '@/lib/api-response';
import { idParamSchema } from '@/shared/website.schema';
import { screenshotFile } from '@/services/screenshots.service';

/**
 * Owner only: a filled form's screenshot, read from the private store through us. The browser keeps it for an hour:
 * the dashboard puts the capture's updatedAt in the address, so a new screenshot gets a new address, and the
 * thumbnail and the full view cost one read. Another account's is not found.
 */
export async function GET(_request: Request, context: RouteContext<'/api/captures/[id]/screenshot'>) {
  try {
    const { userId, db } = await requireAccount();
    const { id } = idParamSchema.parse(await context.params);
    const file = await screenshotFile(db, userId, id);
    const headers = new Headers({
      'Content-Type': file.type,
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': 'inline',
    });
    if (file.bytes !== null) headers.set('Content-Length', String(file.bytes));
    return new NextResponse(file.stream, { headers });
  } catch (error) {
    return fail(error, 'Reading a screenshot');
  }
}
