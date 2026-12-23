import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api-error';
import { deleteAccount, signInWithGoogle } from '@/services/account.service';
import { listGateways, MAX_GATEWAYS, recordGateway, removeGateway } from '@/services/saved-gateways.service';
import { createTestDb, type TestDb } from './helpers/test-db';

// The website services now delete screenshots through server-only modules; there is no Next.js server here.
vi.mock('server-only', () => ({}));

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

const GATEWAY_A = 'gw_00000000-0000-4000-8000-00000000000a';
const GATEWAY_B = 'gw_00000000-0000-4000-8000-00000000000b';

/** A first Google sign-in, as the callback makes it after checking the ID token. */
const newAccount = (email = 'dave@example.com', sub = `google-${email.split('@')[0] ?? ''}`) => signInWithGoogle(test.db, { sub, email });

async function refusal(promise: Promise<unknown>): Promise<ApiError> {
  const error: unknown = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  if (!(error instanceof ApiError)) throw new Error(`Expected an ApiError, got ${String(error)}`);
  return error;
}

describe('Google accounts', () => {
  it('makes an account on the first sign-in and finds the same one by Google id after', async () => {
    const first = await newAccount();
    const again = await signInWithGoogle(test.db, { sub: 'google-dave', email: 'dave@example.com' });

    expect(again.userId).toBe(first.userId);
    // Only the first one is a sign-up, so the welcome email goes out once.
    expect([first.isNew, again.isNew]).toEqual([true, false]);
    expect(await test.rows('users')).toBe(1);
  });

  it('keeps the email up to date when the Google account changes address', async () => {
    const { userId } = await newAccount();
    await signInWithGoogle(test.db, { sub: 'google-dave', email: 'dave@new.example.com' });

    const user = await test.db.user.findUniqueOrThrow({ where: { id: userId } });
    expect(user.email).toBe('dave@new.example.com');
  });

  it('never joins a different Google account to an existing one by email: 409, one row', async () => {
    await newAccount();
    const error = await refusal(signInWithGoogle(test.db, { sub: 'someone-else', email: 'dave@example.com' }));

    expect(error.status).toBe(409);
    expect(error.code).toBe('EMAIL_IN_USE');
    expect(await test.rows('users')).toBe(1);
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

  it('refuses to record a gateway for an account deleted in another browser', async () => {
    const { userId } = await newAccount();
    await deleteAccount(test.db, userId);
    const error = await refusal(recordGateway(test.db, userId, { gatewayId: GATEWAY_A, name: 'Chrome on Windows' }));
    expect([error.status, error.code]).toEqual([401, 'ACCOUNT_DELETED']);
  });

  it('removes an account’s gateways with the account', async () => {
    const { userId } = await newAccount();
    await recordGateway(test.db, userId, { gatewayId: GATEWAY_A, name: 'Mine' });

    await test.db.user.delete({ where: { id: userId } });

    expect(await test.db.savedGateway.count()).toBe(0);
  });
});
