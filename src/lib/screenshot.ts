import { readFile, realpath, stat } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { sniffImage } from './image-type.js';

/** Application form screenshots (milestone P1): up to 5 MB, so a full-length page fits. */
export const SCREENSHOT_MAX_BYTES = 5 * 1_048_576;

/** The screenshot's type from its bytes, or null unless it is a PNG, JPEG or WebP image. */
export function screenshotType(bytes: Uint8Array): { ext: string; mime: string } | null {
  const type = sniffImage(bytes);
  return type && ['png', 'jpg', 'webp'].includes(type.ext) ? type : null;
}

const NOT_LOCAL = 'The screenshot must be a file on this computer, not on a network share or device path (one starting with two slashes). Save it to a local folder first.';

/** A network share or device path: it starts with two slashes, either way round (\\server, //server, \\?\, \\.\). */
function isNetworkOrDevicePath(path: string): boolean {
  return /^[\\/]{2}/.test(path);
}

/** Absolute, and on Windows with its drive letter: other forms there can name something that is not a local file. */
function isFullPath(path: string): boolean {
  return process.platform === 'win32' ? /^[a-z]:[\\/]/i.test(path) : isAbsolute(path);
}

/** Reads and checks a screenshot on this computer before anything is uploaded; returns the bytes or why not. */
export async function readScreenshot(path: string): Promise<{ ok: true; bytes: Buffer; mime: string } | { ok: false; message: string }> {
  // Before anything touches the file system: only looking at a network path already contacts that server.
  if (isNetworkOrDevicePath(path)) return { ok: false, message: NOT_LOCAL };
  if (!isFullPath(path)) return { ok: false, message: 'Give screenshotPath as the full path of the image file on this computer.' };
  // Where links and mapped drives really lead.
  const file = await realpath(path).catch(() => null);
  if (file === null) return { ok: false, message: `No file at ${path}.` };
  if (isNetworkOrDevicePath(file)) return { ok: false, message: NOT_LOCAL };
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) return { ok: false, message: `No file at ${path}.` };
  if (info.size > SCREENSHOT_MAX_BYTES) return { ok: false, message: 'The screenshot is over 5 MB. Save it as a JPEG or WebP, or take the visible part only.' };
  const bytes = await readFile(file);
  const type = screenshotType(bytes);
  if (!type) return { ok: false, message: 'The screenshot must be a PNG, JPEG or WebP image.' };
  return { ok: true, bytes, mime: type.mime };
}
