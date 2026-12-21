import { z } from 'zod';
import { ApiError } from '@/lib/api-error';
import { fail, ok, readBytes } from '@/lib/api-response';
import { db } from '@/lib/db';
import { authMode, databaseUrl } from '@/lib/env';
import { attachScreenshot, readUploadToken, SCREENSHOT_MAX_BYTES, tooLarge } from '@/services/screenshots.service';

const querySchema = z.object({ t: z.string().min(10).max(1000) });

/**
 * A screenshot through the one-time link attach_application gave (an MCP call cannot carry a file): the raw image is
 * the body. The link names the capture and draft version, lasts 10 minutes and works once. No session or key: the
 * signed link is the proof.
 */
export async function PUT(request: Request) {
  try {
    if (authMode() !== 'accounts') throw new ApiError(404, 'NOT_FOUND', 'Not found.');
    const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    const claim = readUploadToken(parsed.success ? parsed.data.t : '');
    const bytes = await readBytes(request, SCREENSHOT_MAX_BYTES, tooLarge);
    const job = await attachScreenshot(db(databaseUrl()), claim.u, { captureId: claim.c, issuedAt: claim.i }, claim.v, bytes);
    return ok({ attached: true, jobId: job.id });
  } catch (error) {
    return fail(error, 'Attaching a screenshot');
  }
}
