import { readFile, realpath, stat } from 'node:fs/promises';
import { isAbsolute } from 'node:path';

/** A network share or device path: it starts with two slashes, either way round (\\\\server, //server, \\\\?\\, \\\\.\\). */
function isNetworkOrDevicePath(path: string): boolean {
  return /^[\\/]{2}/.test(path);
}

/** Absolute, and on Windows with its drive letter: other forms there can name something that is not a local file. */
function isFullPath(path: string): boolean {
  return process.platform === 'win32' ? /^[a-z]:[\\/]/i.test(path) : isAbsolute(path);
}

/** Reads a file an agent names on this computer, before anything is uploaded; returns the bytes or why not. */
export async function readLocalFile(
  path: string,
  maxBytes: number,
  { what, argument, tooBig }: { what: string; argument: string; tooBig: string },
): Promise<{ ok: true; bytes: Buffer } | { ok: false; message: string }> {
  const notLocal = `${what} must be a file on this computer, not on a network share or device path (one starting with two slashes). Save it to a local folder first.`;
  // Before anything touches the file system: only looking at a network path already contacts that server.
  if (isNetworkOrDevicePath(path)) return { ok: false, message: notLocal };
  if (!isFullPath(path)) return { ok: false, message: `Give ${argument} as the full path of the ${what === 'The screenshot' ? 'image ' : ''}file on this computer.` };
  // Where links and mapped drives really lead.
  const file = await realpath(path).catch(() => null);
  if (file === null) return { ok: false, message: `No file at ${path}.` };
  if (isNetworkOrDevicePath(file)) return { ok: false, message: notLocal };
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) return { ok: false, message: `No file at ${path}.` };
  if (info.size > maxBytes) return { ok: false, message: tooBig };
  return { ok: true, bytes: await readFile(file) };
}
