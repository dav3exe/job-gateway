import { fail, ok, readBytes, requireCaller } from '@/lib/api-response';
import { attachScreenshot, SCREENSHOT_MAX_BYTES, tooLarge } from '@/services/screenshots.service';
import { captureScreenshotQuerySchema, captureStageParamSchema } from '@/shared/website.schema';

/**
 * The screenshot of a stage already attached, with the agent's key: the raw PNG, JPEG or WebP image is the body
 * (at most 2 MB), the draft version is ?version=. The same address as the gateway's.
 */
export async function PUT(request: Request, context: RouteContext<'/api/v1/jobs/[id]/draft/capture/[stage]/screenshot'>) {
  try {
    const { userId, db } = await requireCaller(request, 'record');
    const { id, stage } = captureStageParamSchema.parse(await context.params);
    const { version } = captureScreenshotQuerySchema.parse(Object.fromEntries(new URL(request.url).searchParams));
    const bytes = await readBytes(request, SCREENSHOT_MAX_BYTES, tooLarge);
    return ok(await attachScreenshot(db, userId, { jobId: id, stage }, version, bytes));
  } catch (error) {
    return fail(error, 'Attaching a screenshot');
  }
}
