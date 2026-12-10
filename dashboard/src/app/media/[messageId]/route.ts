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
  // The sender of a document chooses its type, so only formats that cannot run scripts open in the browser.
  // Anything else (HTML, SVG, XML and so on) is sent as a download and sandboxed, so it never runs as a page
  // of the dashboard with the owner's session.
  const safe = isSafeInline(file.contentType);
  const headers = {
    'Content-Type': file.contentType,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': safe ? 'inline' : 'attachment',
    ...(safe ? {} : { 'Content-Security-Policy': "sandbox; default-src 'none'" }),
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

/** Images, sound, video, PDF and plain text: shown in the browser. SVG is left out (it can carry scripts). */
function isSafeInline(contentType: string): boolean {
  const type = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  return (
    ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf', 'text/plain'].includes(type) ||
    type.startsWith('audio/') ||
    type.startsWith('video/')
  );
}
