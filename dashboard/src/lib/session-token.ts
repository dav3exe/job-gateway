import { jwtVerify, SignJWT } from 'jose';

/** Shared by proxy.ts and the server: signs and checks the session token. No Node-only APIs here. */
export const SESSION_COOKIE = 'gw_session';
export const SESSION_DAYS = 7;

function key(secret: string): Uint8Array {
  return new TextEncoder().encode(secret);
}

export async function signSession(secret: string): Promise<string> {
  return new SignJWT({ sub: 'owner' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${String(SESSION_DAYS)}d`)
    .sign(key(secret));
}

/** True only for a token this dashboard signed, with HS256, not expired. */
export async function isValidSession(token: string | undefined, secret: string | undefined): Promise<boolean> {
  if (!token || !secret) return false;
  try {
    const { payload } = await jwtVerify(token, key(secret), { algorithms: ['HS256'] });
    return payload.sub === 'owner';
  } catch {
    return false;
  }
}
