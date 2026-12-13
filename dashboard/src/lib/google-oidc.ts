import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { z } from 'zod';
import { ApiError } from './api-error';

/** From https://accounts.google.com/.well-known/openid-configuration (checked 13 Dec 2026). */
const AUTHORIZATION_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const JWKS_URI = 'https://www.googleapis.com/oauth2/v3/certs';
/** Google's ID tokens carry either form. */
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

/** Google's signing keys, fetched when needed and cached by jose. */
const googleKeys = createRemoteJWKSet(new URL(JWKS_URI));

const base64url = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64url');

export const randomToken = (): string => base64url(crypto.getRandomValues(new Uint8Array(32)));

/** PKCE: the challenge sent to Google is the SHA-256 of the verifier kept in our cookie. */
export async function codeChallenge(verifier: string): Promise<string> {
  return base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
}

export function authorizationUrl(input: { clientId: string; redirectUri: string; state: string; nonce: string; challenge: string }): string {
  const url = new URL(AUTHORIZATION_ENDPOINT);
  url.search = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    response_type: 'code',
    // Only who they are: no access to their mail, files or anything else.
    scope: 'openid email',
    state: input.state,
    nonce: input.nonce,
    code_challenge: input.challenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString();
  return url.toString();
}

const tokenResponseSchema = z.object({ id_token: z.string().min(1) });

/** Trades the one-time code for an ID token (server to server, with the client secret and PKCE verifier). */
export async function exchangeCode(
  input: { code: string; verifier: string; clientId: string; clientSecret: string; redirectUri: string },
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const response = await fetchImpl(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: input.code,
      code_verifier: input.verifier,
      client_id: input.clientId,
      client_secret: input.clientSecret,
      redirect_uri: input.redirectUri,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new ApiError(502, 'GOOGLE_REFUSED', `Google refused the sign-in (${String(response.status)}).`);
  const body = tokenResponseSchema.safeParse(await response.json().catch(() => null));
  if (!body.success) throw new ApiError(502, 'GOOGLE_REFUSED', 'Google sent no ID token.');
  return body.data.id_token;
}

const claimsSchema = z.object({
  sub: z.string().min(1).max(255),
  email: z.email().max(254),
  email_verified: z.literal(true, { error: 'Google has not verified this email.' }),
  nonce: z.string(),
});

export interface GoogleIdentity {
  sub: string;
  /** Verified by Google, lowercased. */
  email: string;
}

/**
 * Checks the ID token: Google's signature (RS256), issuer, audience (our client), expiry, our nonce, and a
 * verified email. Anything else is refused.
 */
export async function verifyIdToken(
  idToken: string,
  expected: { clientId: string; nonce: string },
  keys: JWTVerifyGetKey = googleKeys,
): Promise<GoogleIdentity> {
  let payload: unknown;
  try {
    ({ payload } = await jwtVerify(idToken, keys, { issuer: ISSUERS, audience: expected.clientId, algorithms: ['RS256'] }));
  } catch {
    throw new ApiError(401, 'GOOGLE_TOKEN_INVALID', 'Google’s answer could not be checked.');
  }
  const claims = claimsSchema.safeParse(payload);
  if (!claims.success) throw new ApiError(401, 'GOOGLE_TOKEN_INVALID', claims.error.issues[0]?.message ?? 'Google’s answer was incomplete.');
  if (claims.data.nonce !== expected.nonce) throw new ApiError(401, 'GOOGLE_TOKEN_INVALID', 'Google’s answer was not for this sign-in.');
  return { sub: claims.data.sub, email: claims.data.email.toLowerCase() };
}
