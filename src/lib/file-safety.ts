import type { Response } from 'express';

/** Images, sound, video, PDF and plain text: safe to open in a browser. SVG is left out (it can carry scripts). */
function isSafeInline(contentType: string): boolean {
  const type = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  return (
    ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf', 'text/plain'].includes(type) ||
    type.startsWith('audio/') ||
    type.startsWith('video/')
  );
}

/**
 * Headers for a stored file opened through a file link. The sender of a document or a website's logo chooses
 * its type, so only formats that cannot run scripts open in the browser; anything else (HTML, SVG, XML and so
 * on) is sent as a download and sandboxed, so it never runs as a page of the gateway. No sandbox on the safe
 * types: Chrome will not show a sandboxed PDF. `download` (the link's `?download=1`) always sends it as a
 * download: the dashboard's Download button is on another site, where the browser ignores `download`.
 */
export function setFileSafety(res: Response, contentType: string, fileName?: string | null, download = false): void {
  res.set('X-Content-Type-Options', 'nosniff');
  if (!download && isSafeInline(contentType)) {
    res.set('Content-Disposition', 'inline');
  } else {
    // With the sender's file name, so the download keeps it (a page on another site cannot rename it).
    if (fileName) res.attachment(fileName);
    else res.set('Content-Disposition', 'attachment');
    res.set('Content-Security-Policy', "sandbox; default-src 'none'");
  }
}
