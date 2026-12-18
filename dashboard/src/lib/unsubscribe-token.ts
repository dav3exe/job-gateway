import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { sessionSecret } from './env';

/** Which emails a link turns off: the draft notices, the daily summary, or news and updates. */
export const emailKindSchema = z.enum(['drafts', 'daily', 'news']);
export type EmailKind = z.infer<typeof emailKindSchema>;

/**
 * The token in an email's "turn these off" link: an HMAC of the account and the kind of email, so the link works
 * without signing in (mail apps call it themselves, RFC 8058) and cannot be made for another account.
 */
export function unsubscribeToken(userId: string, kind: EmailKind): string {
  return createHmac('sha256', sessionSecret()).update(`unsubscribe:${userId}:${kind}`).digest('base64url');
}

export function isUnsubscribeToken(userId: string, kind: EmailKind, token: string): boolean {
  const expected = Buffer.from(unsubscribeToken(userId, kind));
  const given = Buffer.from(token);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** The link's query: who, which kind, and the token. */
export const unsubscribeQuerySchema = z.object({
  u: z.uuid({ error: 'This link is not complete.' }),
  k: emailKindSchema,
  t: z.string().regex(/^[\w-]{43}$/, { error: 'This link is not complete.' }),
});
