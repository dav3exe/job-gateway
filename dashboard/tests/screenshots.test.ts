import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '@/lib/db';
import { DELETE as deleteAccountRoute, GET as accountRoute } from '@/app/api/account/route';
import { proxy } from '@/proxy';
import { signInWithGoogle } from '@/services/account.service';
import { makeAgentKey } from '@/services/agent-key.service';
import { DAILY_UPLOADS_PER_ACCOUNT, monthlyUploads, screenshotUpload, sweepScreenshots, uploadToken } from '@/services/screenshots.service';
import { attachCapture, saveDraft } from '@/services/website-drafts.service';
import { createJob, getJob } from '@/services/website-jobs.service';
import { createTestDb, type TestDb } from './helpers/test-db';

/** Screenshots of filled forms on our server (M1-1): a real Postgres, and the Blob store kept in memory. */
const now = vi.hoisted(() => ({ userId: null as string | null, db: null as unknown }));
const store = vi.hoisted(() => ({
  files: new Map<string, { bytes: Buffer; type: string; uploadedAt: Date }>(),
  tokens: [] as (string | undefined)[],
  /** Files a listing page holds (Vercel's is 1,000), and whether the next upload fails. */
  pageSize: 1000,
  failPut: false,
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/session', () => ({ currentUserId: () => Promise.resolve(now.userId) }));
vi.mock('@/lib/db', async (original) => ({ ...(await original<typeof import('@/lib/db')>()), db: () => now.db as Db }));
vi.mock('@vercel/blob', () => ({
  put: (pathname: string, bytes: Buffer, options: { access: string; contentType: string; token?: string }) => {
    store.tokens.push(options.token);
    if (options.access !== 'private') throw new Error('Screenshots must be private.');
    if (store.failPut) return Promise.reject(new Error('The Blob store did not answer.'));
    store.files.set(pathname, { bytes, type: options.contentType, uploadedAt: new Date() });
    return Promise.resolve({ pathname });
  },
  get: (pathname: string, options: { token?: string }) => {
    store.tokens.push(options.token);
    const file = store.files.get(pathname);
    return Promise.resolve(file ? { statusCode: 200, stream: new Blob([new Uint8Array(file.bytes)]).stream() } : null);
  },
  del: (paths: string[], options: { token?: string }) => {
    store.tokens.push(options.token);
    for (const path of paths) store.files.delete(path);
    return Promise.resolve();
  },
  list: (options: { prefix: string; cursor?: string; token?: string }) => {
    store.tokens.push(options.token);
    const all = [...store.files].filter(([path]) => path.startsWith(options.prefix)).map(([pathname, file]) => ({ pathname, uploadedAt: file.uploadedAt }));
    const from = Number(options.cursor ?? 0);
    const hasMore = from + store.pageSize < all.length;
    return Promise.resolve({ blobs: all.slice(from, from + store.pageSize), hasMore, ...(hasMore ? { cursor: String(from + store.pageSize) } : {}) });
  },
}));

const TOKEN = 'vercel_blob_rw_test_token';
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 1)]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 2)]);
const GIF = Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(50)]);

let test: TestDb;
let dave: string;
let chloe: string;

beforeAll(async () => {
  test = await createTestDb();
  now.db = test.db;
  vi.stubEnv('AUTH_MODE', 'accounts');
  vi.stubEnv('DATABASE_URL', 'postgresql://unused');
  vi.stubEnv('SESSION_SECRET', 'x'.repeat(40));
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await test.close();
});
beforeEach(async () => {
  await test.reset();
  await test.db.blobUsage.deleteMany();
  store.files.clear();
  store.tokens.length = 0;
  store.pageSize = 1000;
  store.failPut = false;
  vi.stubEnv('BLOB_READ_WRITE_TOKEN', TOKEN);
  dave = (await signInWithGoogle(test.db, { sub: 'dave', email: 'dave@example.com' })).userId;
  chloe = (await signInWithGoogle(test.db, { sub: 'chloe', email: 'chloe@example.com' })).userId;
  now.userId = dave;
});

const form = { channel: 'form' as const, to: 'https://jobs.example.com/apply', text: 'I built the payments service at my last job and would like to do the same for your team.', status: 'pending' as const };
const fields = { stage: 'before_submit' as const, pageUrl: form.to, fields: [{ label: 'Full name', value: 'Dave' }] };

/** A job with a website form draft and its fields attached, as an agent leaves it. */
async function formJob(userId = dave) {
  const { job } = await createJob(test.db, userId, { url: `https://jobs.example.com/role-${crypto.randomUUID()}`, title: 'Backend developer', description: 'Build the payments API in TypeScript.', status: 'new' }, 'agent');
  await saveDraft(test.db, userId, job.id, form);
  return attachCapture(test.db, userId, job.id, { ...fields, version: 1 });
}

const uploadRoute = () => import('@/app/api/v1/jobs/[id]/draft/capture/[stage]/screenshot/route');
const linkRoute = () => import('@/app/api/screenshot-uploads/route');
const viewRoute = () => import('@/app/api/captures/[id]/screenshot/route');

/** PUT with the agent's key, as an HTTP agent sends it. */
async function upload(key: string, jobId: string, body: Buffer | string, version = 1, stage = 'before_submit') {
  const request = new Request(`https://app.example.com/api/v1/jobs/${jobId}/draft/capture/${stage}/screenshot?version=${String(version)}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'image/png' },
    body: typeof body === 'string' ? body : new Uint8Array(body),
  });
  const response = await (await uploadRoute()).PUT(request, { params: Promise.resolve({ id: jobId, stage }) });
  return { status: response.status, body: (await response.json()) as { code?: string; message?: string; data?: { draft: { captures: { id: string; hasScreenshot: boolean }[] } } } };
}

/** PUT through attach_application's one-time link: no session, no key. */
async function viaLink(url: string, body: Buffer) {
  const response = await (await linkRoute()).PUT(new Request(url, { method: 'PUT', headers: { 'Content-Type': 'image/png' }, body: new Uint8Array(body) }));
  return { status: response.status, body: (await response.json()) as { code?: string; message?: string } };
}

async function view(captureId: string) {
  const response = await (await viewRoute()).GET(new Request(`https://app.example.com/api/captures/${captureId}/screenshot`), { params: Promise.resolve({ id: captureId }) });
  return { status: response.status, headers: response.headers, bytes: Buffer.from(await response.arrayBuffer()) };
}

describe('sending a screenshot with the agent key', () => {
  it('stores it privately under the account, and only the owner can see it', async () => {
    const job = await formJob();
    const key = await makeAgentKey(test.db, dave);
    const sent = await upload(key, job.id, PNG);
    expect(sent.status).toBe(200);
    const capture = sent.body.data!.draft.captures[0]!;
    expect(capture.hasScreenshot).toBe(true);

    const [path] = [...store.files.keys()];
    expect(path).toMatch(new RegExp(`^local/screenshots/${dave}/[\\w-]+\\.png$`));
    expect(store.files.get(path!)?.type).toBe('image/png');
    // The token is always passed, so the package never looks for Vercel's own sign-in.
    expect(store.tokens.every((token) => token === TOKEN)).toBe(true);

    const seen = await view(capture.id);
    expect(seen.status).toBe(200);
    expect(seen.bytes.equals(PNG)).toBe(true);
    expect(seen.headers.get('content-type')).toBe('image/png');
    expect(seen.headers.get('cache-control')).toBe('private, max-age=3600');
    expect(seen.headers.get('x-content-type-options')).toBe('nosniff');

    now.userId = chloe;
    expect((await view(capture.id)).status).toBe(404);
    now.userId = null;
    expect((await view(capture.id)).status).toBe(401);
  });

  it('refuses another account’s job, a stale version, a missing stage, too large and anything but PNG, JPEG or WebP', async () => {
    const job = await formJob();
    const key = await makeAgentKey(test.db, dave);
    expect(await upload(await makeAgentKey(test.db, chloe), job.id, PNG)).toMatchObject({ status: 404, body: { code: 'NOT_FOUND' } });
    expect((await upload(key, job.id, PNG, 2)).body.message).toContain('now version 1');
    expect((await upload(key, job.id, PNG, 1, 'after_submit')).body.message).toContain('Attach the after_submit fields first');
    expect((await upload(key, job.id, Buffer.concat([PNG, Buffer.alloc(2 * 1_048_576)]))).status).toBe(413);
    expect((await upload(key, job.id, 'not an image')).status).toBe(415);
    expect((await upload(key, job.id, GIF)).status).toBe(415);
    expect((await upload(key, job.id, Buffer.alloc(0))).status).toBe(400);
    expect(store.files.size).toBe(0);
    expect((await upload(key, job.id, JPEG)).status).toBe(200);
  });

  it('a second screenshot replaces the first, and new fields or a new draft delete it', async () => {
    const job = await formJob();
    const key = await makeAgentKey(test.db, dave);
    await upload(key, job.id, PNG);
    const [first] = [...store.files.keys()];
    await upload(key, job.id, JPEG);
    expect([...store.files.keys()]).toHaveLength(1);
    expect(store.files.has(first!)).toBe(false);

    const again = await attachCapture(test.db, dave, job.id, { ...fields, version: 1 });
    expect(again.draft?.captures[0]?.hasScreenshot).toBe(false);
    expect(store.files.size).toBe(0);

    await upload(key, job.id, PNG);
    expect(store.files.size).toBe(1);
    await saveDraft(test.db, dave, job.id, form);
    expect(store.files.size).toBe(0);
  });

  it('an account sends at most 30 a day, even to the same form over and over', async () => {
    const job = await formJob();
    const key = await makeAgentKey(test.db, dave);
    for (let sent = 0; sent < DAILY_UPLOADS_PER_ACCOUNT; sent += 1) expect((await upload(key, job.id, PNG)).status).toBe(200);
    expect(await upload(key, job.id, JPEG)).toMatchObject({ status: 429, body: { code: 'TOO_MANY_SCREENSHOTS' } });
    // A new draft and new fields do not start the count again.
    await saveDraft(test.db, dave, job.id, form);
    await attachCapture(test.db, dave, job.id, { ...fields, version: 2 });
    expect((await upload(key, job.id, PNG, 2)).status).toBe(429);
    // Another account has its own share.
    const theirs = await formJob(chloe);
    expect((await upload(await makeAgentKey(test.db, chloe), theirs.id, PNG)).status).toBe(200);
  });

  it('stops at the month’s allowance, before anything is stored', async () => {
    const job = await formJob();
    const key = await makeAgentKey(test.db, dave);
    await test.db.blobUsage.create({ data: { month: new Date().toISOString().slice(0, 7), uploads: monthlyUploads() - 1 } });
    expect((await upload(key, job.id, PNG)).status).toBe(200);
    expect(await upload(key, job.id, JPEG)).toMatchObject({ status: 503, body: { code: 'SCREENSHOTS_FULL' } });
    expect(store.files.size).toBe(1);
  });

  it('gives the day’s upload back when the store fails, so it does not count against the account', async () => {
    const job = await formJob();
    const key = await makeAgentKey(test.db, dave);
    await test.db.screenshotDay.create({ data: { userId: dave, day: new Date().toISOString().slice(0, 10), uploads: DAILY_UPLOADS_PER_ACCOUNT - 1 } });
    store.failPut = true;
    expect((await upload(key, job.id, PNG)).status).toBe(500);
    store.failPut = false;
    expect((await upload(key, job.id, PNG)).status).toBe(200);
    expect(await upload(key, job.id, JPEG)).toMatchObject({ status: 429, body: { code: 'TOO_MANY_SCREENSHOTS' } });
  });

  it('keeps preview and local runs to a small share of the allowance production shares with them', () => {
    expect(monthlyUploads()).toBe(100);
    vi.stubEnv('VERCEL_ENV', 'preview');
    expect(monthlyUploads()).toBe(100);
    vi.stubEnv('VERCEL_ENV', 'production');
    expect(monthlyUploads()).toBe(1500);
    vi.stubEnv('VERCEL_ENV', '');
  });

  it('without the store’s token, says screenshots are off and the fields stay', async () => {
    vi.stubEnv('BLOB_READ_WRITE_TOKEN', '');
    const job = await formJob();
    expect(await upload(await makeAgentKey(test.db, dave), job.id, PNG)).toMatchObject({ status: 503, body: { code: 'SCREENSHOTS_OFF' } });
    expect(screenshotUpload('https://app.example.com', dave, job, 'before_submit')).toHaveProperty('unavailable');
    expect((await getJob(test.db, dave, job.id)).draft?.captures[0]?.fields).toEqual(fields.fields);
  });
});

describe('the one-time link attach_application gives', () => {
  it('works once, for 10 minutes, for that capture only', async () => {
    const job = await formJob();
    const link = screenshotUpload('https://app.example.com', dave, job, 'before_submit');
    if (!('url' in link)) throw new Error('Expected a link');
    expect(link).toMatchObject({ method: 'PUT', maxBytes: 2 * 1_048_576 });
    expect(link.url.startsWith('https://app.example.com/api/screenshot-uploads?t=')).toBe(true);

    now.userId = null;
    expect((await viaLink(link.url, PNG)).status).toBe(200);
    expect((await getJob(test.db, dave, job.id)).draft?.captures[0]?.hasScreenshot).toBe(true);
    expect((await viaLink(link.url, JPEG)).body.message).toContain('used already');

    const capture = job.draft!.captures[0]!;
    const old = uploadToken({ c: capture.id, u: dave, v: 1, i: Date.now() - 11 * 60_000 });
    expect((await viaLink(`https://app.example.com/api/screenshot-uploads?t=${old}`, PNG)).body.message).toContain('expired');
    const forged = uploadToken({ c: capture.id, u: chloe, v: 1, i: Date.now() }).split('.')[0]!;
    const [, signature] = link.url.split('t=')[1]!.split('.');
    expect((await viaLink(`https://app.example.com/api/screenshot-uploads?t=${forged}.${signature!}`, PNG)).status).toBe(401);
    expect((await viaLink('https://app.example.com/api/screenshot-uploads', PNG)).status).toBe(401);
  });

  it('is open at the front door, while the owner’s screenshot route still needs a session', async () => {
    const through = async (path: string) => (await proxy(new NextRequest(`https://app.example.com${path}`))).status;
    expect(await through('/api/screenshot-uploads?t=x')).toBe(200);
    expect(await through('/api/captures/abc/screenshot')).toBe(401);
  });
});

describe('deleting the account', () => {
  const remove = (body: unknown) => deleteAccountRoute(new Request('https://app.example.com/api/account', { method: 'DELETE', body: JSON.stringify(body) }));

  it('deletes everything it stored, screenshots included, signs this browser out, and leaves other accounts alone', async () => {
    await upload(await makeAgentKey(test.db, dave), (await formJob()).id, PNG);
    now.userId = chloe;
    const hers = await formJob(chloe);
    await upload(await makeAgentKey(test.db, chloe), hers.id, PNG);
    now.userId = dave;
    expect(store.files.size).toBe(2);

    const response = await remove({ confirm: 'DELETE' });

    expect(response.status).toBe(200);
    expect(response.headers.get('set-cookie')).toContain('gw_session=;');
    expect((await test.db.user.findMany({ select: { id: true } })).map((user) => user.id)).toEqual([chloe]);
    expect((await test.db.websiteJob.findMany({ select: { id: true } })).map((job) => job.id)).toEqual([hers.id]);
    expect([...store.files.keys()].every((path) => path.includes(chloe))).toBe(true);
    expect(store.files.size).toBe(1);
  });

  it('deletes nothing without the typed word, or signed out', async () => {
    for (const body of [null, {}, { confirm: 'delete' }, { confirm: 'DELETE', userId: chloe }]) expect((await remove(body)).status).toBe(400);
    now.userId = null;
    expect((await remove({ confirm: 'DELETE' })).status).toBe(401);
    expect(await test.db.user.count()).toBe(2);
  });

  it('signs out another browser still signed in to it', async () => {
    expect(await (await accountRoute()).json()).toEqual({ data: { email: 'dave@example.com' } });
    await remove({ confirm: 'DELETE' });
    const response = await accountRoute();
    expect([response.status, response.headers.get('set-cookie')?.includes('gw_session=;')]).toEqual([401, true]);
  });

  it('signs that browser out from any other page too, instead of failing', async () => {
    await remove({ confirm: 'DELETE' });
    const { POST } = await import('@/app/api/v1/jobs/route');
    const response = await POST(new Request('https://app.example.com/api/v1/jobs', { method: 'POST', body: JSON.stringify({ url: 'https://jobs.example.com/role-1', title: 'Backend developer', description: 'Build the payments API in TypeScript.' }) }));
    expect([response.status, ((await response.json()) as { code: string }).code, response.headers.get('set-cookie')?.includes('gw_session=;')]).toEqual([401, 'ACCOUNT_DELETED', true]);
  });
});

describe('the daily clean-up', () => {
  it('deletes screenshots 30 days after sending or 60 days after they came, and files no capture points to', async () => {
    const key = await makeAgentKey(test.db, dave);
    const [sent, unsent, fresh] = [await formJob(), await formJob(), await formJob()];
    for (const job of [sent, unsent, fresh]) await upload(key, job.id, PNG);
    const day = 24 * 60 * 60_000;
    await test.db.websiteJob.update({ where: { id: sent.id }, data: { draftSentAt: new Date(Date.now() - 31 * day) } });
    await test.db.websiteCapture.updateMany({ where: { jobId: unsent.id }, data: { screenshotAt: new Date(Date.now() - 61 * day) } });
    store.files.set(`local/screenshots/${dave}/left-over.png`, { bytes: PNG, type: 'image/png', uploadedAt: new Date(Date.now() - 2 * 60 * 60_000) });
    store.files.set(`local/screenshots/${dave}/on-its-way.png`, { bytes: PNG, type: 'image/png', uploadedAt: new Date() });

    expect(await sweepScreenshots(test.db)).toEqual({ expired: 2, orphans: 1 });
    expect((await getJob(test.db, dave, sent.id)).draft?.captures[0]?.hasScreenshot).toBe(false);
    expect((await getJob(test.db, dave, unsent.id)).draft?.captures[0]?.hasScreenshot).toBe(false);
    expect((await getJob(test.db, dave, fresh.id)).draft?.captures[0]?.hasScreenshot).toBe(true);
    expect([...store.files.keys()].sort()).toEqual([...[...store.files.keys()].filter((path) => path.endsWith('on-its-way.png')), (await test.db.websiteCapture.findFirst({ where: { jobId: fresh.id } }))!.screenshotPath!].sort());
  });

  it('reads every page of the store’s list, not only the first', async () => {
    store.pageSize = 2;
    const old = new Date(Date.now() - 2 * 60 * 60_000);
    for (let n = 1; n <= 5; n += 1) store.files.set(`local/screenshots/${dave}/left-over-${String(n)}.png`, { bytes: PNG, type: 'image/png', uploadedAt: old });
    expect(await sweepScreenshots(test.db)).toEqual({ expired: 0, orphans: 5 });
    expect(store.files.size).toBe(0);
  });
});
