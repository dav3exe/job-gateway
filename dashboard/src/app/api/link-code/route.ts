import { gateway } from '@/lib/gateway';
import { errorResponse, unauthorized } from '@/lib/route-auth';

/** The WhatsApp QR code for the link dialog, polled while it is open. It links an account, so it is never cached. */
export async function GET() {
  const denied = await unauthorized();
  if (denied) return denied;
  try {
    return Response.json({ data: await gateway.linkCode() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return errorResponse(error, 'Could not get a code from the gateway.');
  }
}
