import { createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { keyIdOf, readAccountLink, readLinkKey, signAccountLink } from '@/lib/account-link-token';
import { ApiError } from '@/lib/api-error';
import { signInWithGoogle } from '@/services/account.service';
import { renewAccountLink } from '@/services/account-link.service';
import { listGateways, recordGateway, removeGateway } from '@/services/saved-gateways.service';
import { createTestDb, type TestDb } from './helpers/test-db';

// The website services now delete screenshots through server-only modules; there is no Next.js server here.
vi.mock('server-only', () => ({}));

const GATEWAY = 'gw_00000000-0000-4000-8000-00000000000a';
const key = generateKeyPairSync('ed25519').privateKey;
const now = new Date('2026-12-16T12:00:00Z');
const daysLater = (days: number) => new Date(now.getTime() + days * 24 * 60 * 60_000);

let test: TestDb;
let userId: string;

beforeAll(async () => {
  test = await createTestDb();
});
afterAll(async () => {
  await test.close();
});
beforeEach(async () => {
  await test.reset();
  userId = (await signInWithGoogle(test.db, { sub: 'google-dave', email: 'dave@example.com' })).userId;
  await recordGateway(test.db, userId, { gatewayId: GATEWAY, name: 'Chrome on Windows' });
});

async function refusal(promise: Promise<unknown>): Promise<ApiError> {
  const error: unknown = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  if (!(error instanceof ApiError)) throw new Error(`Expected an ApiError, got ${String(error)}`);
  return error;
}

describe('the account link token', () => {
  it('has the shape the gateway checks (src/lib/account-link-token.ts)', async () => {
    const [head = '', body = '', signature = ''] = (await signAccountLink(key, { userId, gatewayId: GATEWAY }, now)).split('.');
    const publicKey = createPublicKey(key);
    const json = (part: string): unknown => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    const issued = now.getTime() / 1000;

    expect(json(head)).toEqual({ alg: 'EdDSA', kid: keyIdOf(publicKey) });
    expect(json(body)).toEqual({ iss: 'job-gateway-dashboard', aud: 'job-gateway', sub: userId, gid: GATEWAY, iat: issued, exp: issued + 8 * 86_400 });
    expect(verify(null, Buffer.from(`${head}.${body}`), publicKey, Buffer.from(signature, 'base64url'))).toBe(true);
  });

  it('is refused when another key signed it', async () => {
    const other = generateKeyPairSync('ed25519').privateKey;
    expect(await readAccountLink(key, await signAccountLink(other, { userId, gatewayId: GATEWAY }, now), now)).toBeNull();
  });

  it('reads the key from its env form, and refuses another kind of key', () => {
    const base64 = key.export({ type: 'pkcs8', format: 'der' }).toString('base64');
    expect(keyIdOf(createPublicKey(readLinkKey(base64)))).toBe(keyIdOf(createPublicKey(key)));
    const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64');
    expect(() => readLinkKey(ec)).toThrow('Ed25519');
  });
});

describe('renewing', () => {
  it('gives a fresh token while the gateway is in the account, also for one that ran out on a switched-off computer', async () => {
    const token = await signAccountLink(key, { userId, gatewayId: GATEWAY }, now);
    for (const when of [daysLater(1), daysLater(30)]) {
      const fresh = await renewAccountLink(test.db, key, token, when);
      expect(fresh).not.toBe(token);
      expect(await readAccountLink(key, fresh, when)).toEqual({ userId, gatewayId: GATEWAY });
    }
    expect((await refusal(renewAccountLink(test.db, key, token, daysLater(120)))).status).toBe(401);
  });

  it('answers 410 LINK_REMOVED once the gateway is removed, or the account deleted', async () => {
    const token = await signAccountLink(key, { userId, gatewayId: GATEWAY }, now);
    const [saved] = await listGateways(test.db, userId);
    await removeGateway(test.db, userId, saved?.id ?? '');
    expect(await refusal(renewAccountLink(test.db, key, token, now))).toMatchObject({ status: 410, code: 'LINK_REMOVED' });

    await recordGateway(test.db, userId, { gatewayId: GATEWAY, name: 'Again' });
    await test.db.user.delete({ where: { id: userId } });
    expect(await refusal(renewAccountLink(test.db, key, token, now))).toMatchObject({ status: 410, code: 'LINK_REMOVED' });
  });

  it('does not count a failing database as a removal', async () => {
    const token = await signAccountLink(key, { userId, gatewayId: GATEWAY }, now);
    const broken = { savedGateway: { findUnique: () => Promise.reject(new Error('53000')) } } as unknown as TestDb['db'];
    await expect(renewAccountLink(broken, key, token, now)).rejects.not.toBeInstanceOf(ApiError);
  });
});
