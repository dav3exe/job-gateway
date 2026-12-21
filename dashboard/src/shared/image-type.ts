// Copied from src/lib/image-type.ts by scripts/copy-shared.mjs. Edit it there.
/** A picture format the gateway keeps, told apart by its first bytes, never by a name or a server's claim. */
export interface ImageType {
  ext: 'png' | 'jpg' | 'gif' | 'webp' | 'ico';
  mime: string;
}

const MIME: Record<ImageType['ext'], string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  ico: 'image/x-icon',
};

const startsWith = (data: Uint8Array, bytes: number[], offset = 0): boolean => bytes.every((byte, index) => data[offset + index] === byte);

/**
 * The format of a picture from its bytes, or null for anything else. SVG is refused on purpose: it can
 * carry scripts, which would run if the file were opened on the dashboard's address.
 */
export function sniffImage(data: Uint8Array): ImageType | null {
  let ext: ImageType['ext'] | null = null;
  if (startsWith(data, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ext = 'png';
  else if (startsWith(data, [0xff, 0xd8, 0xff])) ext = 'jpg';
  else if (startsWith(data, [0x47, 0x49, 0x46, 0x38])) ext = 'gif';
  else if (startsWith(data, [0x52, 0x49, 0x46, 0x46]) && startsWith(data, [0x57, 0x45, 0x42, 0x50], 8)) ext = 'webp';
  else if (startsWith(data, [0x00, 0x00, 0x01, 0x00]) && data.length > 6) ext = 'ico';
  return ext ? { ext, mime: MIME[ext] } : null;
}

/** The type to serve a saved picture with, from the extension the gateway gave it. */
export function mimeForExt(ext: string): string | null {
  return ext in MIME ? MIME[ext as ImageType['ext']] : null;
}
