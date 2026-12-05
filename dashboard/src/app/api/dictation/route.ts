import { z } from 'zod';
import { gateway } from '@/lib/gateway';
import { errorResponse, unauthorized } from '@/lib/route-auth';

const bodySchema = z.strictObject({
  text: z.string().trim().min(1).max(10_000),
  subject: z.string().trim().max(200).optional(),
});

/** Sends dictated text to the gateway, where the owner's AI agent picks it up and tidies it. */
export async function POST(request: Request) {
  const denied = await unauthorized();
  if (denied) return denied;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ message: 'Send the dictated text (up to 10,000 characters).', code: 'VALIDATION_ERROR' }, { status: 400 });
  try {
    return Response.json({ data: await gateway.queueDictation(parsed.data) }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return errorResponse(error, 'Could not send that to the agent.');
  }
}
