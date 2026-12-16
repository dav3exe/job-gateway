import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SESSION_COOKIE, signSession, type SessionSubject } from '@/lib/session-token';
import { signInWithGoogle } from '@/services/account.service';
import { createTestDb, type TestDb } from './helpers/test-db';

const SECRET = 'a-test-session-secret-of-more-than-32-characters';

/** What the request carries and reaches, set by each test. */
const request = vi.hoisted(() => ({ cookie: undefined as string | undefined, db: undefined as unknown }));

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({
  cookies: () => Promise.resolve({ get: (name: string) => (name === 'gw_session' && request.cookie ? { name, value: request.cookie } : undefined) }),
}));
// As Next.js does it: both stop the page by throwing.
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
  notFound: () => {
    throw new Error('not found');
  },
}));
vi.mock('@/lib/db', async (original) => ({ ...(await original<typeof import('@/lib/db')>()), db: () => request.db }));

const { isAdmin, requireAdmin } = await import('@/lib/session');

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
  vi.stubEnv('ADMIN_EMAILS', 'admin@example.com');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

async function signInAs(subject: SessionSubject): Promise<void> {
  expect(SESSION_COOKIE).toBe('gw_session');
  request.cookie = await signSession(SECRET, subject);
}

async function signInWithEmail(email: string): Promise<string> {
  const { userId } = await signInWithGoogle(test.db, { sub: `google-${email}`, email });
  await signInAs(`user:${userId}`);
  return userId;
}

describe('requireAdmin', () => {
  it('lets an account on the list in and says who it is', async () => {
    const userId = await signInWithEmail('admin@example.com');

    expect(await requireAdmin()).toEqual({ userId, email: 'admin@example.com' });
    expect(await isAdmin()).toBe(true);
  });

  it('ignores case, spaces and empty entries in the list, and the case of the account email', async () => {
    vi.stubEnv('ADMIN_EMAILS', ' first@example.com ,, ADMIN@Example.com , ');
    await signInWithEmail('Admin@example.COM');

    await expect(requireAdmin()).resolves.toMatchObject({ email: 'Admin@example.COM' });
  });

  it('answers not found to any other signed-in account, a look-alike address included', async () => {
    for (const email of ['someone@example.com', 'admin@example.com.evil.example', 'xadmin@example.com']) {
      await signInWithEmail(email);

      await expect(requireAdmin()).rejects.toThrow('not found');
      expect(await isAdmin()).toBe(false);
    }
  });

  it('sends a signed-out visitor, or one with a forged session, to sign-in', async () => {
    await expect(requireAdmin()).rejects.toThrow('redirect /login');

    request.cookie = await signSession('another-secret-of-more-than-32-characters!', 'user:00000000-0000-4000-8000-000000000001');
    await expect(requireAdmin()).rejects.toThrow('redirect /login');
    expect(await isAdmin()).toBe(false);
  });

  it('has no admins when ADMIN_EMAILS is missing, empty or only commas', async () => {
    await signInWithEmail('admin@example.com');
    for (const value of [undefined, '', ' , ,']) {
      vi.stubEnv('ADMIN_EMAILS', value);

      await expect(requireAdmin()).rejects.toThrow('not found');
      expect(await isAdmin()).toBe(false);
    }
  });

  it('answers not found when the account was deleted but its session is still valid', async () => {
    const userId = await signInWithEmail('admin@example.com');
    await test.db.user.delete({ where: { id: userId } });

    await expect(requireAdmin()).rejects.toThrow('not found');
  });

  it('stops being an admin as soon as the email leaves the list, without signing in again', async () => {
    await signInWithEmail('admin@example.com');
    await expect(requireAdmin()).resolves.toBeDefined();

    vi.stubEnv('ADMIN_EMAILS', 'someone-else@example.com');

    await expect(requireAdmin()).rejects.toThrow('not found');
  });

  it('has no admin area in password mode, even for the owner', async () => {
    vi.stubEnv('AUTH_MODE', 'password');
    await signInAs('owner');

    await expect(requireAdmin()).rejects.toThrow('not found');
    expect(await isAdmin()).toBe(false);
  });
});
