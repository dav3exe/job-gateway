import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type CryptoKey, type JWTPayload, type JWTVerifyGetKey } from 'jose';
import { beforeAll, describe, expect, it } from 'vitest';
import { ApiError } from '@/lib/api-error';
import { authorizationUrl, codeChallenge, exchangeCode, verifyIdToken } from '@/lib/google-oidc';
import { openPendingSignIn, publicOrigin, sameState, sealPendingSignIn } from '@/lib/oauth-state';

const CLIENT_ID = '1234-test.apps.googleusercontent.com';
const NONCE = 'nonce-nonce-nonce-nonce-nonce';
const SECRET = 'a-session-secret-of-at-least-32-characters';

let googleKey: CryptoKey;
let googleKeys: JWTVerifyGetKey;
let strangerKey: CryptoKey;

beforeAll(async () => {
  const google = await generateKeyPair('RS256');
  googleKey = google.privateKey;
  googleKeys = createLocalJWKSet({ keys: [{ ...(await exportJWK(google.publicKey)), kid: 'google', alg: 'RS256' }] });
  strangerKey = (await generateKeyPair('RS256')).privateKey;
});

/** An ID token shaped like Google's, signed with the stand-in Google key unless another is given. */
function idToken(claims: JWTPayload = {}, options: { key?: CryptoKey; issuer?: string; audience?: string; expires?: string } = {}) {
  return new SignJWT({ email: 'Dave@Example.com', email_verified: true, nonce: NONCE, ...claims })
    .setProtectedHeader({ alg: 'RS256', kid: 'google' })
    .setSubject('google-dave')
    .setIssuer(options.issuer ?? 'https://accounts.google.com')
    .setAudience(options.audience ?? CLIENT_ID)
    .setIssuedAt()
    .setExpirationTime(options.expires ?? '5m')
    .sign(options.key ?? googleKey);
}

async function refusal(promise: Promise<unknown>): Promise<ApiError> {
  const error: unknown = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  if (!(error instanceof ApiError)) throw new Error(`Expected an ApiError, got ${String(error)}`);
  return error;
}

const verify = async (token: Promise<string>) => verifyIdToken(await token, { clientId: CLIENT_ID, nonce: NONCE }, googleKeys);

describe('Google ID token', () => {
  it('accepts a good token and returns the Google id and the email in lower case', async () => {
    await expect(verify(idToken())).resolves.toEqual({ sub: 'google-dave', email: 'dave@example.com' });
  });

  it('accepts the issuer without https too (Google uses both)', async () => {
    await expect(verify(idToken({}, { issuer: 'accounts.google.com' }))).resolves.toMatchObject({ sub: 'google-dave' });
  });

  it.each<[string, () => Promise<string>]>([
    ['signed by a key that is not Google’s', () => idToken({}, { key: strangerKey })],
    ['for another app (audience)', () => idToken({}, { audience: 'other.apps.googleusercontent.com' })],
    ['from another issuer', () => idToken({}, { issuer: 'https://evil.example' })],
    ['expired', () => idToken({}, { expires: '-1m' })],
    ['for another sign-in (nonce)', () => idToken({ nonce: 'someone-elses-nonce-value' })],
    ['with an email Google has not verified', () => idToken({ email_verified: false })],
    ['without an email', () => idToken({ email: undefined })],
  ])('refuses a token %s with 401', async (_name, make) => {
    const error = await refusal(verify(make()));

    expect(error.status).toBe(401);
    expect(error.code).toBe('GOOGLE_TOKEN_INVALID');
  });
});

describe('PKCE and the Google sign-in link', () => {
  it('makes the S256 challenge from RFC 7636’s example', async () => {
    await expect(codeChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).resolves.toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });

  it('asks Google only for who they are, with state, nonce and the S256 challenge', () => {
    const url = new URL(authorizationUrl({ clientId: CLIENT_ID, redirectUri: 'https://dash.example/api/auth/google/callback', state: 's', nonce: 'n', challenge: 'c' }));

    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: CLIENT_ID,
      redirect_uri: 'https://dash.example/api/auth/google/callback',
      response_type: 'code',
      scope: 'openid email',
      state: 's',
      nonce: 'n',
      code_challenge: 'c',
      code_challenge_method: 'S256',
    });
  });

  it('sends the code with the verifier and secret, and turns a refusal into 502', async () => {
    let sent: URLSearchParams | null = null;
    const ok: typeof fetch = (_url, init) => {
      sent = init?.body as URLSearchParams;
      return Promise.resolve(Response.json({ id_token: 'the-token' }));
    };
    const refused: typeof fetch = () => Promise.resolve(Response.json({ error: 'invalid_grant' }, { status: 400 }));
    const input = { code: 'c', verifier: 'v', clientId: CLIENT_ID, clientSecret: 'secret-secret', redirectUri: 'https://dash.example/cb' };

    await expect(exchangeCode(input, ok)).resolves.toBe('the-token');
    expect(Object.fromEntries(sent ?? new URLSearchParams())).toMatchObject({ grant_type: 'authorization_code', code: 'c', code_verifier: 'v' });
    const error = await refusal(exchangeCode(input, refused));
    expect(error.status).toBe(502);
  });
});

describe('pending sign-in cookie', () => {
  const pending = { state: 'state-state-state-state-1', verifier: 'v'.repeat(43), nonce: 'nonce-nonce-nonce-nonce-1' };

  it('opens what it sealed', async () => {
    await expect(openPendingSignIn(await sealPendingSignIn(pending, SECRET), SECRET)).resolves.toEqual(pending);
  });

  it('refuses a cookie sealed with another secret, a changed one, or none', async () => {
    const sealed = await sealPendingSignIn(pending, SECRET);

    await expect(openPendingSignIn(sealed, 'another-secret-of-at-least-32-characters')).resolves.toBeNull();
    await expect(openPendingSignIn(`${sealed}x`, SECRET)).resolves.toBeNull();
    await expect(openPendingSignIn(undefined, SECRET)).resolves.toBeNull();
  });

  it('refuses a session token used as the cookie', async () => {
    const session = await new SignJWT({ sub: 'owner' }).setProtectedHeader({ alg: 'HS256' }).setExpirationTime('5m').sign(new TextEncoder().encode(SECRET));

    await expect(openPendingSignIn(session, SECRET)).resolves.toBeNull();
  });

  it('compares the returned state exactly', () => {
    expect(sameState('abc', 'abc')).toBe(true);
    expect(sameState('abc', 'abd')).toBe(false);
    expect(sameState('abc', 'abcd')).toBe(false);
  });
});

describe('public origin', () => {
  const request = (headers: Record<string, string>) => ({ headers: new Headers(headers), nextUrl: new URL('http://localhost:4200/api/auth/google/start') });

  it('uses the address the browser used, not the server hostname', () => {
    expect(publicOrigin(request({ host: '127.0.0.1:4200' }))).toBe('http://127.0.0.1:4200');
    expect(publicOrigin(request({ host: 'internal', 'x-forwarded-host': 'job-gateway-one.vercel.app', 'x-forwarded-proto': 'https' }))).toBe(
      'https://job-gateway-one.vercel.app',
    );
  });

  it('falls back to the server address for a malformed Host', () => {
    expect(publicOrigin(request({ host: 'evil.example/path' }))).toBe('http://localhost:4200');
    expect(publicOrigin(request({ host: 'a.example', 'x-forwarded-proto': 'javascript' }))).toBe('http://localhost:4200');
  });
});
