import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decrypt, encrypt } from '../../src/lib/crypto.js';

describe('encrypt / decrypt', () => {
  const key = randomBytes(32);

  it('round-trips text and never returns the plaintext in the payload', () => {
    const payload = encrypt('session secret', key);

    expect(payload).not.toContain('session secret');
    expect(decrypt(payload, key)).toBe('session secret');
  });

  it('uses a fresh IV, so the same text encrypts differently each time', () => {
    expect(encrypt('same', key)).not.toBe(encrypt('same', key));
  });

  it('rejects a tampered payload', () => {
    const [iv, tag, data] = encrypt('session secret', key).split('.');
    const flipped = Buffer.from(data ?? '', 'base64');
    flipped[0] = (flipped[0] ?? 0) ^ 0xff;

    expect(() => decrypt([iv, tag, flipped.toString('base64')].join('.'), key)).toThrow();
  });

  it('rejects the wrong key', () => {
    expect(() => decrypt(encrypt('session secret', key), randomBytes(32))).toThrow();
  });
});
