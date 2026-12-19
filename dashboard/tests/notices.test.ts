import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SESSION_COOKIE, signSession } from '@/lib/session-token';
import { config } from '@/proxy';
import { EMPTY_NOTICE, type NoticeForm } from '@/schemas/notice.schema';
import { signInWithGoogle } from '@/services/account.service';
import { listNotices, liveNotices, MAX_LIVE_NOTICES, postNotice, withdrawNotice, type PublicNotice } from '@/services/notice.service';
import { createTestDb, type TestDb } from './helpers/test-db';

const SECRET = 'a-test-session-secret-of-more-than-32-characters';
const request = vi.hoisted(() => ({ cookie: undefined as string | undefined, cookieReads: 0, db: undefined as unknown }));

vi.mock('server-only', () => ({}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
vi.mock('next/headers', () => ({
  cookies: () => {
    request.cookieReads += 1;
    return Promise.resolve({ get: (name: string) => (name === SESSION_COOKIE && request.cookie ? { name, value: request.cookie } : undefined) });
  },
}));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
  notFound: () => {
    throw new Error('not found');
  },
}));
vi.mock('@/lib/db', async (original) => ({ ...(await original<typeof import('@/lib/db')>()), db: () => request.db }));

const actions = await import('@/app/(admin)/admin/notices/actions');
const route = await import('@/app/api/notices/route');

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
  request.cookieReads = 0;
  vi.stubEnv('SESSION_SECRET', SECRET);
  vi.stubEnv('AUTH_MODE', 'accounts');
  vi.stubEnv('DATABASE_URL', 'postgresql://unused.example/test');
  vi.stubEnv('ADMIN_EMAILS', 'admin@example.com');
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const ADMIN_ID = '00000000-0000-4000-8000-000000000001';
const NOTICE: NoticeForm = { title: 'A new tool', body: 'Agents can now read notices.', length: 'week' };
const NOW = new Date('2026-12-19T10:00:00Z');
const daysOn = (days: number) => new Date(NOW.getTime() + days * 24 * 60 * 60_000);

async function signIn(name: string): Promise<string> {
  const email = `${name}@example.com`;
  const { userId } = await signInWithGoogle(test.db, { sub: `google-${email}`, email });
  request.cookie = await signSession(SECRET, `user:${userId}`);
  return userId;
}

describe('GET /api/notices', () => {
  it('gives anyone the live notices, for the CDN to keep 30 minutes, without looking at who asks', async () => {
    const id = await postNotice(test.db, ADMIN_ID, NOTICE);
    const response = await route.GET();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('public, max-age=0, s-maxage=1800');
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(request.cookieReads).toBe(0);
    const { data } = (await response.json()) as { data: PublicNotice[] };
    expect(data).toEqual([{ id, title: NOTICE.title, body: NOTICE.body, postedAt: expect.any(String) as string, expiresAt: expect.any(String) as string }]);
  });

  it('never lets an error be kept, and does not exist without accounts', async () => {
    vi.stubEnv('AUTH_MODE', 'password');
    const response = await route.GET();
    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toBeNull();
  });

  it('is left alone by the sign-in check, which every other API path goes through', () => {
    const checked = (url: string) => unstable_doesMiddlewareMatch({ config, nextConfig: {}, url });
    expect(checked('/api/notices')).toBe(false);
    for (const url of ['/api/notices/1', '/api/noticesx', '/api/skills', '/api/notifications', '/admin', '/agent']) expect(checked(url)).toBe(true);
  });
});

describe('notices', () => {
  it('end on their day, or stay until withdrawn', async () => {
    await postNotice(test.db, ADMIN_ID, NOTICE, NOW);
    await postNotice(test.db, ADMIN_ID, { ...NOTICE, title: 'Stays', length: 'always' }, daysOn(1));
    const titles = async (at: Date) => (await liveNotices(test.db, at)).map((notice) => notice.title);
    expect(await titles(daysOn(6))).toEqual(['Stays', NOTICE.title]);
    expect(await titles(daysOn(8))).toEqual(['Stays']);
    const admin = await listNotices(test.db, daysOn(8));
    expect([admin.live.map((notice) => notice.title), admin.ended.map((notice) => notice.title)]).toEqual([['Stays'], [NOTICE.title]]);
  });

  it('can be withdrawn once', async () => {
    const id = await postNotice(test.db, ADMIN_ID, NOTICE, NOW);
    await withdrawNotice(test.db, id, NOW);
    expect(await liveNotices(test.db, NOW)).toEqual([]);
    expect((await listNotices(test.db, NOW)).ended[0]?.withdrawnAt).toBe(NOW.toISOString());
    await expect(withdrawNotice(test.db, id, NOW)).rejects.toThrow('already ended');
  });

  it('are limited to what a gateway reads at once', async () => {
    for (let n = 0; n < MAX_LIVE_NOTICES; n += 1) await postNotice(test.db, ADMIN_ID, NOTICE, NOW);
    await expect(postNotice(test.db, ADMIN_ID, NOTICE, NOW)).rejects.toThrow('Withdraw an old one first');
  });
});

describe('the admin actions', () => {
  it('post and withdraw for an admin', async () => {
    const userId = await signIn('admin');
    expect(await actions.postNoticeAction(NOTICE)).toEqual({ ok: true });
    const saved = await test.db.notice.findFirstOrThrow();
    expect(saved.createdBy).toBe(userId);
    expect(await actions.withdrawNoticeAction(saved.id)).toEqual({ ok: true });
    expect(await actions.withdrawNoticeAction(saved.id)).toMatchObject({ ok: false });
  });

  it('check what is written', async () => {
    await signIn('admin');
    for (const bad of [EMPTY_NOTICE, { ...NOTICE, title: 'x'.repeat(101) }, { ...NOTICE, body: 'x'.repeat(1001) }, { ...NOTICE, body: 'hidden \u202e text' }, { ...NOTICE, title: 'two\nlines' }]) {
      expect(await actions.postNoticeAction(bad)).toMatchObject({ ok: false });
    }
    expect(await test.rows('notices')).toBe(0);
  });

  it('do not exist for anyone else', async () => {
    const id = await postNotice(test.db, ADMIN_ID, NOTICE);
    await expect(actions.postNoticeAction(NOTICE)).rejects.toThrow('redirect /login');
    await signIn('someone');
    await expect(actions.postNoticeAction(NOTICE)).rejects.toThrow('not found');
    await expect(actions.withdrawNoticeAction(id)).rejects.toThrow('not found');
    expect(await test.rows('notices')).toBe(1);
  });
});
