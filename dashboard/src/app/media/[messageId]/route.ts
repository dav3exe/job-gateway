import { cookies } from 'next/headers';
import { sessionSecret } from '@/lib/env';
import { gateway } from '@/lib/gateway';
import { isValidSession, SESSION_COOKIE } from '@/lib/session-token';

/** Streams a downloaded flyer or document from the gateway, so the browser never needs the gateway key. */
export async function GET(_request: Request, { params }: { params: Promise<{ messageId: string }> }) {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!(await isValidSession(token, sessionSecret()))) {
    return Response.json({ message: 'Sign in first.', code: 'UNAUTHORIZED' }, { status: 401 });
  }
  const { messageId } = await params;
  if (!/^[a-z0-9]{1,64}$/i.test(messageId)) {
    return Response.json({ message: 'Media not found.', code: 'NOT_FOUND' }, { status: 404 });
  }
  const file = await gateway.media(messageId);
  if (!file) return Response.json({ message: 'Media not found.', code: 'NOT_FOUND' }, { status: 404 });
  return new Response(file.body, {
    headers: {
      'Content-Type': file.contentType,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': 'inline',
    },
  });
}
