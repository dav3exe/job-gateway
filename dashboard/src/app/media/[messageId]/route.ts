import { cookies } from 'next/headers';
import { sessionSecret } from '@/lib/env';
import { gateway } from '@/lib/gateway';
import { parseRange } from '@/lib/range';
import { isValidSession, SESSION_COOKIE } from '@/lib/session-token';

/** Streams a downloaded flyer or document from the gateway, so the browser never needs the gateway key. */
export async function GET(request: Request, { params }: { params: Promise<{ messageId: string }> }) {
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

  const size = file.body.byteLength;
  const headers = {
    'Content-Type': file.contentType,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': 'inline',
    'Accept-Ranges': 'bytes',
  };
  const range = parseRange(request.headers.get('range'), size);
  if (range === 'invalid') {
    return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${String(size)}` } });
  }
  if (range) {
    return new Response(file.body.slice(range.start, range.end + 1), {
      status: 206,
      headers: { ...headers, 'Content-Range': `bytes ${String(range.start)}-${String(range.end)}/${String(size)}`, 'Content-Length': String(range.end - range.start + 1) },
    });
  }
  return new Response(file.body, { headers: { ...headers, 'Content-Length': String(size) } });
}
