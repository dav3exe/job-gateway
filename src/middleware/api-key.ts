import { createHash, timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';

/**
 * Requires `Authorization: Bearer <API_KEY>` on every request. Compares SHA-256 digests in
 * constant time, so neither the key's length nor its content leaks through timing.
 */
export function requireApiKey(apiKey: string): RequestHandler {
  const expected = createHash('sha256').update(apiKey).digest();
  return (req, res, next) => {
    const header = req.get('authorization') ?? '';
    const provided = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';
    const actual = createHash('sha256').update(provided).digest();
    if (provided.length === 0 || !timingSafeEqual(actual, expected)) {
      res.status(401).json({ message: 'Missing or invalid API key.', code: 'UNAUTHORIZED' });
      return;
    }
    next();
  };
}
