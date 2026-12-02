import { mediaRefSchema, type MediaRef } from '../schemas/normalized-event.schema.js';
import { decrypt, encrypt } from './crypto.js';

/** Encrypts a media download reference for storage. */
export function sealMediaRef(ref: MediaRef, key: Buffer): string {
  return encrypt(JSON.stringify(ref), key);
}

/** Decrypts and validates a stored media reference. Throws if tampered with or malformed. */
export function openMediaRef(sealed: string, key: Buffer): MediaRef {
  return mediaRefSchema.parse(JSON.parse(decrypt(sealed, key)));
}
