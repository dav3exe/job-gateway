import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SESSION_COOKIE, signSession } from '@/lib/session-token';
import { signInWithGoogle } from '@/services/account.service';
import { createTestDb, type TestDb } from './helpers/test-db';

const SECRET = 'a-test-session-secret-of-more-than-32-characters';
const request = vi.hoisted(() => ({ cookie: undefined as string | undefined, db: undefined as unknown }));

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({
  cookies: () => Promise.resolve({ get: (name: string) => (name === SESSION_COOKIE && request.cookie ? { name, value: request.cookie } : undefined) }),
}));
vi.mock('@/lib/db', async (original) => ({ ...(await original<typeof import('@/lib/db')>()), db: () => request.db }));

const account = await import('@/app/api/account/route');
const sessions = await import('@/app/api/account/sessions/route');

let test: TestDb;

beforeAll(async () => {
  test = await createTestDb();
  request.db = test.db;
});

afterAll(async () => {
  await test.close();
});

beforeEach(async () => {
  await test.reset();
  request.cookie = undefined;
  vi.stubEnv('SESSION_SECRET', SECRET);
  vi.stubEnv('AUTH_MODE', 'accounts');
  vi.stubEnv('DATABASE_URL', 'postgresql://unused.example/test');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

/** A session cookie signed `secondsAgo` before now, as another browser would hold it. */
async function sessionFrom(userId: string, secondsAgo: number): Promise<string> {
  vi.useFakeTimers({ now: Date.now() - secondsAgo * 1000, toFake: ['Date'] });
  const cookie = await signSession(SECRET, `user:${userId}`);
  vi.useRealTimers();
  return cookie;
}

describe('Sign out of all devices', () => {
  it('ends every earlier session, this browser’s too, and a new sign-in works', async () => {
    const { userId } = await signInWithGoogle(test.db, { sub: 'google-ada', email: 'ada@example.com' });
    const otherBrowser = await sessionFrom(userId, 60);
    request.cookie = await sessionFrom(userId, 30);
    expect((await account.GET()).status).toBe(200);

    const signedOut = await sessions.DELETE();
    expect(signedOut.status).toBe(200);
    expect(signedOut.headers.get('set-cookie')).toContain(`${SESSION_COOKIE}=;`);

    for (const cookie of [request.cookie, otherBrowser]) {
      request.cookie = cookie;
      expect((await account.GET()).status).toBe(401);
    }
    request.cookie = await signSession(SECRET, `user:${userId}`);
    expect((await account.GET()).status).toBe(200);
  });

  it('leaves other accounts signed in', async () => {
    const ada = await signInWithGoogle(test.db, { sub: 'google-ada', email: 'ada@example.com' });
    const bo = await signInWithGoogle(test.db, { sub: 'google-bo', email: 'bo@example.com' });
    request.cookie = await sessionFrom(ada.userId, 30);
    await sessions.DELETE();

    request.cookie = await sessionFrom(bo.userId, 30);
    expect((await account.GET()).status).toBe(200);
  });
});
