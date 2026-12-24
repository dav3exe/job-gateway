import 'server-only';
import { del, get, list, put } from '@vercel/blob';

/**
 * The private Vercel Blob store that holds application form screenshots (docs/plans/mobile.md, M1-1). The token is
 * always passed in: without it the package would look for Vercel's own sign-in (OIDC), which can read the Vercel
 * CLI's files on this computer. Without the token, screenshots are off and the fields are still attached.
 */
function blobToken(): string | null {
  const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
  return token ? token : null;
}

export const canStoreScreenshots = (): boolean => blobToken() !== null;

function requireToken(): string {
  const token = blobToken();
  if (!token) throw new Error('BLOB_READ_WRITE_TOKEN is not set.');
  return token;
}

/**
 * Where a file goes: under the deployment's environment (preview and production can share one store and one
 * month's allowance, so each keeps to its own folder), then the account, then a random name.
 */
export function blobPath(userId: string, ext: string): string {
  const environment = process.env.VERCEL_ENV || 'local';
  return `${environment}/screenshots/${userId}/${crypto.randomUUID()}.${ext}`;
}

/** Saves a file, private: it is read only through our own owner-only route. */
export async function saveBlob(pathname: string, bytes: Buffer, contentType: string): Promise<void> {
  await put(pathname, bytes, { access: 'private', contentType, token: requireToken(), addRandomSuffix: false, allowOverwrite: false });
}

/** A saved file as a stream, or null when the store no longer has it. */
export async function readBlob(pathname: string): Promise<ReadableStream<Uint8Array> | null> {
  const found = await get(pathname, { access: 'private', token: requireToken() });
  return found?.statusCode === 200 ? found.stream : null;
}

/**
 * Deletes files, after the rows that pointed to them are gone. Deleting is free on Vercel's plans. A failure is
 * logged, never thrown: the request that removed the rows has already succeeded, and the daily clean-up retries.
 */
export async function deleteBlobs(pathnames: (string | null)[]): Promise<void> {
  const paths = pathnames.filter((path): path is string => path !== null);
  const token = blobToken();
  if (paths.length === 0 || !token) return;
  try {
    await del(paths, { token });
  } catch (error) {
    console.error('Could not delete screenshots from the Blob store', { count: paths.length, error });
  }
}

/** Every file under a folder, for the daily clean-up, 1,000 a page. Each page counts against the month's allowance. */
export async function listBlobs(prefix: string): Promise<{ pathname: string; uploadedAt: Date }[]> {
  const token = blobToken();
  if (!token) return [];
  const files: { pathname: string; uploadedAt: Date }[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({ prefix, limit: 1000, cursor, token });
    files.push(...page.blobs.map((blob) => ({ pathname: blob.pathname, uploadedAt: blob.uploadedAt })));
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return files;
}
