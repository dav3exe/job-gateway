import { createHash, createPublicKey, verify, type KeyObject } from 'node:crypto';
import { z } from 'zod';

/**
 * The website's public keys (Ed25519, SPKI DER in base64). It signs account links with the private half, which
 * lives only in its own settings (dashboard/scripts/make-link-key.mjs). To replace a key: add the new one here,
 * release the app, switch the website to it once gateways have updated, then drop the old one.
 */
export const WEBSITE_PUBLIC_KEYS: readonly string[] = ['MCowBQYDK2VwAyEAte6ZT//5D15zipztSVgQP3dkqOCQxFlwT6BONhf6Sv0='];

/** Same names as dashboard/src/lib/account-link-token.ts, which makes the tokens. */
const ISSUER = 'job-gateway-dashboard';
const AUDIENCE = 'job-gateway';

const headerSchema = z.object({ alg: z.literal('EdDSA'), kid: z.string() });
const claimsSchema = z.object({
  iss: z.literal(ISSUER),
  aud: z.literal(AUDIENCE),
  sub: z.uuid(),
  gid: z.string(),
  iat: z.number().int(),
  exp: z.number().int(),
});

export interface AccountLinkClaims {
  accountId: string;
  gatewayId: string;
  issuedAt: Date;
  expiresAt: Date;
}

function keyById(keys: readonly string[], id: string): KeyObject | null {
  for (const key of keys) {
    const der = Buffer.from(key, 'base64');
    if (createHash('sha256').update(der).digest('base64url').slice(0, 16) === id) return createPublicKey({ key: der, format: 'der', type: 'spki' });
  }
  return null;
}

const json = (part: string): unknown => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

/**
 * What a token says, if the website signed it; else null. Expiry is left to the caller, which needs to tell "ran
 * out" from "not ours". Only EdDSA with a key listed above is accepted, whatever the token's header asks for.
 */
export function readAccountLinkToken(token: string, keys: readonly string[] = WEBSITE_PUBLIC_KEYS): AccountLinkClaims | null {
  const [head, body, signature, ...rest] = token.split('.');
  if (!head || !body || !signature || rest.length > 0) return null;
  try {
    const header = headerSchema.safeParse(json(head));
    const key = header.success ? keyById(keys, header.data.kid) : null;
    if (!key || !verify(null, Buffer.from(`${head}.${body}`), key, Buffer.from(signature, 'base64url'))) return null;
    const claims = claimsSchema.safeParse(json(body));
    if (!claims.success) return null;
    const { sub, gid, iat, exp } = claims.data;
    return { accountId: sub, gatewayId: gid, issuedAt: new Date(iat * 1000), expiresAt: new Date(exp * 1000) };
  } catch {
    return null;
  }
}
