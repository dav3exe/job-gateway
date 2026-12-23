import { sniffImage } from './image-type.js';
import { readLocalFile } from './local-file.js';

/** Application form screenshots (milestone P1): up to 5 MB, so a full-length page fits. */
export const SCREENSHOT_MAX_BYTES = 5 * 1_048_576;

/** The screenshot's type from its bytes, or null unless it is a PNG, JPEG or WebP image. */
export function screenshotType(bytes: Uint8Array): { ext: string; mime: string } | null {
  const type = sniffImage(bytes);
  return type && ['png', 'jpg', 'webp'].includes(type.ext) ? type : null;
}

/** Reads and checks a screenshot on this computer before anything is uploaded; returns the bytes or why not. */
export async function readScreenshot(path: string): Promise<{ ok: true; bytes: Buffer; mime: string } | { ok: false; message: string }> {
  const file = await readLocalFile(path, SCREENSHOT_MAX_BYTES, {
    what: 'The screenshot',
    argument: 'screenshotPath',
    tooBig: 'The screenshot is over 5 MB. Save it as a JPEG or WebP, or take the visible part only.',
  });
  if (!file.ok) return file;
  const type = screenshotType(file.bytes);
  if (!type) return { ok: false, message: 'The screenshot must be a PNG, JPEG or WebP image.' };
  return { ok: true, bytes: file.bytes, mime: type.mime };
}
