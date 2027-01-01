import { createHash, createPrivateKey, createPublicKey, type KeyObject } from 'node:crypto';
import { errors, jwtVerify, SignJWT } from 'jose';
import { z } from 'zod';

/**
 * The signed note that tells a gateway "this account is signed in and has you in its list" (milestone M1-A,
 * docs/plans/mobile.md). The gateway checks it with the public key that ships in its code
 * (src/lib/account-link-token.ts there) and lets the owner's agent work while it is valid. Two routes accept
 * it: the renewal, and the three numbers for the daily email (api/daily-counts).
 */
export const LINK_ISSUER = 'job-gateway-dashboard';
export const LINK_AUDIENCE = 'job-gateway';
/** Renewed daily, so a gateway that cannot reach us keeps its agent working for 7 more days. */
export const LINK_DAYS = 8;
/** A gateway switched off for longer than the token lasts may still renew it, up to this long after. */
const RENEWABLE_DAYS = 90;
const DAY_SECONDS = 24 * 60 * 60;

export interface AccountLink {
  userId: string;
  gatewayId: string;
}

const claimsSchema = z.object({ sub: z.uuid(), gid: z.string().regex(/^gw_[0-9a-f-]{36}$/) });

/** Names a key by its public half, so a gateway can tell which of its known keys signed a token. */
export function keyIdOf(publicKey: KeyObject): string {
  return createHash('sha256').update(publicKey.export({ type: 'spki', format: 'der' })).digest('base64url').slice(0, 16);
}

/** The private key from its env form: an Ed25519 key, PKCS8 DER in base64. */
export function readLinkKey(base64: string): KeyObject {
  const key = createPrivateKey({ key: Buffer.from(base64, 'base64'), format: 'der', type: 'pkcs8' });
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('ACCOUNT_LINK_PRIVATE_KEY is not an Ed25519 key.');
  return key;
}

export async function signAccountLink(key: KeyObject, { userId, gatewayId }: AccountLink, now = new Date()): Promise<string> {
  const issuedAt = Math.floor(now.getTime() / 1000);
  return new SignJWT({ gid: gatewayId })
    .setProtectedHeader({ alg: 'EdDSA', kid: keyIdOf(createPublicKey(key)) })
    .setIssuer(LINK_ISSUER)
    .setAudience(LINK_AUDIENCE)
    .setSubject(userId)
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + LINK_DAYS * DAY_SECONDS)
    .sign(key);
}

/** Whose link a token we signed is for, or null. Accepts one that ran out up to RENEWABLE_DAYS ago: renewing is what it is for. */
export async function readAccountLink(key: KeyObject, token: string, now = new Date()): Promise<AccountLink | null> {
  try {
    const { payload } = await jwtVerify(token, createPublicKey(key), {
      algorithms: ['EdDSA'],
      issuer: LINK_ISSUER,
      audience: LINK_AUDIENCE,
      currentDate: now,
      clockTolerance: RENEWABLE_DAYS * DAY_SECONDS,
    });
    const claims = claimsSchema.safeParse(payload);
    return claims.success ? { userId: claims.data.sub, gatewayId: claims.data.gid } : null;
  } catch (error) {
    if (error instanceof errors.JOSEError) return null;
    throw error;
  }
}
