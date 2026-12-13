import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ApiError } from '@/lib/api-error';
import { signInSchema, signUpSchema } from '@/schemas/account.schema';
import { signIn, signUp } from '@/services/account.service';
import { assertAttemptsLeft, ATTEMPT_WINDOW_MS, clearAttempts, noteAttempt } from '@/services/auth-attempts.service';
import { listGateways, MAX_GATEWAYS, recordGateway, removeGateway } from '@/services/saved-gateways.service';
import { createTestDb, type TestDb } from './helpers/test-db';

let test: TestDb;

beforeAll(async () => {
  test = await createTestDb();
});

afterAll(async () => {
  await test.close();
});

beforeEach(async () => {
  await test.reset();
});

const PASSWORD = 'correct horse battery';
const GATEWAY_A = 'gw_00000000-0000-4000-8000-00000000000a';
const GATEWAY_B = 'gw_00000000-0000-4000-8000-00000000000b';

/** Signs up through the same schema the form uses, so emails are normalised the same way. */
const newAccount = (email = 'Dave@Example.com ') => signUp(test.db, signUpSchema.parse({ email, password: PASSWORD }));

async function refusal(promise: Promise<unknown>): Promise<ApiError> {
  const error: unknown = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  if (!(error instanceof ApiError)) throw new Error(`Expected an ApiError, got ${String(error)}`);
  return error;
}

describe('accounts', () => {
  it('signs up, stores only a bcrypt hash, and signs in with the email in any case', async () => {
    const { userId } = await newAccount();
    const stored = await test.db.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true, passwordHash: true } });
    const signedIn = await signIn(test.db, signInSchema.parse({ email: 'DAVE@example.COM', password: PASSWORD }));

    expect(stored.email).toBe('dave@example.com');
    expect(stored.passwordHash).toMatch(/^\$2[aby]\$12\$/);
    expect(stored.passwordHash).not.toContain(PASSWORD);
    expect(signedIn.userId).toBe(userId);
  });

  it('leaves the password hash out of queries that do not ask for it', async () => {
    const { userId } = await newAccount();
    const user = await test.db.user.findUniqueOrThrow({ where: { id: userId } });

    expect(user).not.toHaveProperty('passwordHash');
    expect(user.email).toBe('dave@example.com');
  });

  it('refuses a second account with the same email (any case) with 409, and keeps one row', async () => {
    await newAccount();
    const error = await refusal(newAccount('dave@EXAMPLE.com'));

    expect(error.status).toBe(409);
    expect(error.code).toBe('EMAIL_TAKEN');
    expect(await test.rows('users')).toBe(1);
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    await newAccount();
    const wrong = await refusal(signIn(test.db, { email: 'dave@example.com', password: 'not the password' }));
    const unknown = await refusal(signIn(test.db, { email: 'nobody@example.com', password: PASSWORD }));

    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.code).toBe('INVALID_CREDENTIALS');
    expect(unknown.message).toBe(wrong.message);
  });
});

describe('sign-in attempts', () => {
  const keys = ['signin:email:dave@example.com', 'signin:ip:203.0.113.9'];

  it('refuses with 429 once a key reaches the limit, and counts each key on its own', async () => {
    const now = new Date('2026-12-13T12:00:00Z');
    for (let i = 0; i < 3; i += 1) await noteAttempt(test.db, keys, now);

    const error = await refusal(assertAttemptsLeft(test.db, [keys[0] ?? ''], 3, now));
    await expect(assertAttemptsLeft(test.db, ['signin:email:other@example.com'], 3, now)).resolves.toBeUndefined();

    expect(error.status).toBe(429);
    expect(error.code).toBe('RATE_LIMITED');
  });

  it('stops counting attempts after 15 minutes and deletes them', async () => {
    const then = new Date('2026-12-13T12:00:00Z');
    for (let i = 0; i < 3; i += 1) await noteAttempt(test.db, keys, then);
    const later = new Date(then.getTime() + ATTEMPT_WINDOW_MS + 1);

    await expect(assertAttemptsLeft(test.db, keys, 3, later)).resolves.toBeUndefined();
    expect(await test.db.authAttempt.count()).toBe(0);
  });

  it('clears only the account key after a good sign-in, so the address limit still holds', async () => {
    const now = new Date('2026-12-13T12:00:00Z');
    for (let i = 0; i < 3; i += 1) await noteAttempt(test.db, keys, now);
    await clearAttempts(test.db, keys[0] ?? '');

    expect(await test.db.authAttempt.count({ where: { key: keys[0] } })).toBe(0);
    expect(await test.db.authAttempt.count({ where: { key: keys[1] } })).toBe(3);
  });
});

describe('saved gateways', () => {
  it('saves a gateway once, keeps when it was first paired, and marks it seen again', async () => {
    const { userId } = await newAccount();
    const first = new Date('2026-12-13T10:00:00Z');
    const again = new Date('2026-12-13T11:00:00Z');
    await recordGateway(test.db, userId, { gatewayId: GATEWAY_A, name: 'Chrome on Windows' }, first);
    const saved = await recordGateway(test.db, userId, { gatewayId: GATEWAY_A, name: 'Edge on Windows' }, again);

    expect(saved).toMatchObject({ gatewayId: GATEWAY_A, name: 'Edge on Windows', pairedAt: first.toISOString(), lastSeenAt: again.toISOString() });
    expect(await test.db.savedGateway.count()).toBe(1);
  });

  it("lists only the signed-in account's gateways, last reached first", async () => {
    const dave = (await newAccount()).userId;
    const chloe = (await newAccount('chloe@example.com')).userId;
    await recordGateway(test.db, dave, { gatewayId: GATEWAY_A, name: 'Older' }, new Date('2026-12-13T10:00:00Z'));
    await recordGateway(test.db, dave, { gatewayId: GATEWAY_B, name: 'Newer' }, new Date('2026-12-13T11:00:00Z'));
    await recordGateway(test.db, chloe, { gatewayId: GATEWAY_A, name: "Chloe's" });

    const list = await listGateways(test.db, dave);

    expect(list.map((gateway) => gateway.name)).toEqual(['Newer', 'Older']);
    expect(await listGateways(test.db, chloe)).toHaveLength(1);
  });

  it("answers 404 for another account's gateway and leaves it in place", async () => {
    const dave = (await newAccount()).userId;
    const chloe = (await newAccount('chloe@example.com')).userId;
    const hers = await recordGateway(test.db, chloe, { gatewayId: GATEWAY_A, name: "Chloe's" });

    const error = await refusal(removeGateway(test.db, dave, hers.id));
    await removeGateway(test.db, chloe, hers.id);

    expect(error.status).toBe(404);
    expect(error.code).toBe('NOT_FOUND');
    expect(await test.db.savedGateway.count()).toBe(0);
  });

  it(`refuses a new gateway past ${String(MAX_GATEWAYS)}, but still marks a known one seen`, async () => {
    const { userId } = await newAccount();
    const now = new Date('2026-12-13T10:00:00Z');
    await test.db.savedGateway.createMany({
      data: Array.from({ length: MAX_GATEWAYS }, (_, i) => ({
        userId,
        gatewayId: `gw_00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
        name: `Gateway ${String(i)}`,
        pairedAt: now,
        lastSeenAt: now,
      })),
    });

    const error = await refusal(recordGateway(test.db, userId, { gatewayId: GATEWAY_A, name: 'One more' }));
    const known = await recordGateway(test.db, userId, { gatewayId: 'gw_00000000-0000-4000-8000-000000000000', name: 'Gateway 0' });

    expect(error.status).toBe(409);
    expect(error.code).toBe('TOO_MANY_GATEWAYS');
    expect(known.name).toBe('Gateway 0');
  });

  it('removes an account’s gateways with the account', async () => {
    const { userId } = await newAccount();
    await recordGateway(test.db, userId, { gatewayId: GATEWAY_A, name: 'Mine' });

    await test.db.user.delete({ where: { id: userId } });

    expect(await test.db.savedGateway.count()).toBe(0);
  });
});
