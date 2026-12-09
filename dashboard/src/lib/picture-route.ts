import 'server-only';
import { gateway } from '@/lib/gateway';
import { unauthorized } from '@/lib/route-auth';

/**
 * Serves a chat picture or site logo from the gateway to a signed-in browser, so the gateway key never
 * reaches it. Not cached, like media: a cached copy would still show after signing out.
 */
export async function pictureResponse(kind: 'chats' | 'sources', id: string): Promise<Response> {
  const denied = await unauthorized();
  if (denied) return denied;
  const notFound = Response.json({ message: 'Picture not found.', code: 'NOT_FOUND' }, { status: 404 });
  if (!/^[a-z0-9]{1,64}$/i.test(id)) return notFound;
  const file = await gateway.picture(kind, id);
  if (!file) return notFound;
  return new Response(file.body, {
    headers: {
      'Content-Type': file.contentType,
      'Content-Length': String(file.body.byteLength),
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': 'inline',
    },
  });
}
