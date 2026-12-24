import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '@/lib/db';
import { proxy } from '@/proxy';
import { signInWithGoogle } from '@/services/account.service';
import { removeGateway, stopCopy } from '@/services/saved-gateways.service';
import { accountOfKey, gatewayOfKey, makeSyncKey } from '@/services/sync-key.service';
import type { SyncAction, SyncJob, SyncPush, SyncSite } from '@/shared/sync.schema';
import { saveDraftBodySchema } from '@/shared/website.schema';
import { createTestDb, type TestDb } from './helpers/test-db';

/** The copy a gateway keeps of its website jobs (M1-4), through the routes both sides call, with a real Postgres. */
const now = vi.hoisted(() => ({ userId: null as string | null, db: null as unknown, raised: [] as string[] }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/session', () => ({ currentUserId: () => Promise.resolve(now.userId) }));
vi.mock('@/lib/db', async (original) => ({ ...(await original<typeof import('@/lib/db')>()), db: () => now.db as Db }));
// Next.js's cache exists only in a running server; the flag itself was measured on Vercel.
vi.mock('@/lib/sync-flag', () => ({ readSyncFlag: (id: string) => Promise.resolve(now.raised.filter((item) => item === id).length), raiseSyncFlag: (id: string) => void now.raised.push(id) }));

let test: TestDb;
let dave: string;
let chloe: string;
let gateway: string;

beforeAll(async () => {
  test = await createTestDb();
  now.db = test.db;
  vi.stubEnv('AUTH_MODE', 'accounts');
  vi.stubEnv('DATABASE_URL', 'postgresql://unused');
  vi.stubEnv('SESSION_SECRET', 'a-secret-only-for-these-tests-0123456789');
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await test.close();
});
beforeEach(async () => {
  await test.reset();
  now.raised = [];
  dave = (await signInWithGoogle(test.db, { sub: 'dave', email: 'dave@example.com' })).userId;
  chloe = (await signInWithGoogle(test.db, { sub: 'chloe', email: 'chloe@example.com' })).userId;
  now.userId = dave;
  gateway = await addGateway(dave, 'gw_1');
});

const addGateway = async (userId: string, gatewayId: string) =>
  (await test.db.savedGateway.create({ data: { userId, gatewayId, name: gatewayId, pairedAt: new Date(), lastSeenAt: new Date() } })).id;

const request = (path: string, method: string, body?: unknown, key?: string) =>
  new Request(`https://app.example.com/api/${path}`, { method, headers: key ? { Authorization: `Bearer ${key}` } : {}, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
async function read(response: Response) {
  const text = await response.text();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the tests read many shapes
  return { status: response.status, body: (text ? JSON.parse(text) : null) as any };
}
const sync = () => import('@/app/api/sync/route');
const pull = async (key: string) => read(await (await sync()).GET(request('sync', 'GET', undefined, key)));
const push = async (key: string, body: SyncPush) => read(await (await sync()).POST(request('sync', 'POST', body, key)));
const exported = async (key: string, cursor?: string) =>
  read(await (await import('@/app/api/sync/export/route')).GET(request(`sync/export${cursor ? `?cursor=${cursor}` : ''}`, 'GET', undefined, key)));
const flag = async (key: string) => read(await (await import('@/app/api/sync/flag/route')).GET(request('sync/flag', 'GET', undefined, key)));

/** What the owner does on the copy, as the dashboard calls it. */
const at = (id: string) => ({ params: Promise.resolve({ id }) }) as never;
const owner = {
  approve: async (id: string, body: unknown) => read(await (await import('@/app/api/v1/jobs/[id]/draft/approve/route')).POST(request('x', 'POST', body), at(id))),
  sendBack: async (id: string, body: unknown) => read(await (await import('@/app/api/v1/jobs/[id]/draft/changes/route')).POST(request('x', 'POST', body), at(id))),
  job: async (id: string, body: unknown) => read(await (await import('@/app/api/v1/jobs/[id]/route')).PATCH(request('x', 'PATCH', body), at(id))),
  addJob: async (body: unknown) => read(await (await import('@/app/api/v1/jobs/route')).POST(request('x', 'POST', body))),
  addSite: async (url: string) => read(await (await import('@/app/api/v1/sources/route')).POST(request('x', 'POST', { url }))),
  site: async (id: string, body: unknown) => read(await (await import('@/app/api/v1/sources/[id]/route')).PATCH(request('x', 'PATCH', body), at(id))),
  removeSite: async (id: string) => read(await (await import('@/app/api/v1/sources/[id]/route')).DELETE(request('x', 'DELETE'), at(id))),
  instruct: async (platform: string, body: unknown) =>
    read(await (await import('@/app/api/v1/instructions/[platform]/route')).PUT(request('x', 'PUT', body), { params: Promise.resolve({ platform }) } as never)),
  changes: async () => read(await (await import('@/app/api/v1/changes/route')).GET(request('x', 'GET'))),
  dismiss: async (id: string) => read(await (await import('@/app/api/v1/changes/[id]/route')).DELETE(request('x', 'DELETE'), at(id))),
};

const outcomeOf = async (id: string, body: unknown) => read(await (await import('@/app/api/v1/jobs/[id]/outcome/route')).PUT(request('x', 'PUT', body), at(id)));
const historyOf = async (id: string) => (await read(await (await import('@/app/api/v1/jobs/[id]/history/route')).GET(request('x', 'GET'), at(id)))).body.data.items;

const TIME = '2026-12-17T08:00:00.000Z';
const TEXT = 'I built the payments service at my last job and would like to do the same for your team. Can we talk this week?';
const site = (url = 'https://jobs.example.com', more: Partial<SyncSite> = {}): SyncSite => ({
  url, name: 'Jobs', searchFor: null, instructions: null, sendPolicy: null, enabled: true, createdBy: 'owner', lastCheckedAt: null, lastCheckNote: null,
  sweepEveryHours: 6, sweepRequestedAt: null, needsOwner: false, createdAt: TIME, updatedAt: TIME, ...more,
});
const draft = (more: Partial<NonNullable<SyncJob['draft']>> = {}): SyncJob['draft'] => ({
  channel: 'email', to: 'hr@example.com', subject: null, text: TEXT, status: 'pending', note: null, checks: [], version: 1, updatedAt: TIME, approvedAt: null, sentAt: null, ...more,
});
const job = (n: number, more: Partial<SyncJob> = {}): SyncJob => ({
  url: `https://jobs.example.com/role-${String(n)}`, siteUrl: 'https://jobs.example.com', createdBy: 'agent', kind: 'job', contact: null, text: `Listing ${String(n)}`, postedAt: null,
  status: 'new', statusChangedAt: null, note: null, extracted: { role: `Role ${String(n)}` }, dedupeKey: `key-${String(n)}`, duplicateOfUrl: null, createdAt: TIME, draft: null, captures: [], ...more,
});
const base = (sites: SyncSite[] = [site()]) => ({ sites, instructions: [] });

/** A gateway that finished its first sync with these. */
async function synced(jobs: SyncJob[] = [], sites = [site()]): Promise<string> {
  const key = await makeSyncKey(test.db, dave, gateway);
  expect((await push(key, { base: base(sites), jobs, last: true })).status).toBe(200);
  return key;
}
const idOf = async (n: number) => (await test.db.websiteJob.findFirstOrThrow({ where: { userId: dave, url: job(n).url } })).id;
const actions = async (key: string): Promise<SyncAction[]> => ((await pull(key)).body.data.changes as { action: SyncAction }[]).map((change) => change.action);

describe('the key', () => {
  it('names its account by itself, is stored only as a hash, and opens nothing once changed', async () => {
    const key = await makeSyncKey(test.db, dave, gateway);
    expect(accountOfKey(key)).toBe(dave);
    expect((await test.db.savedGateway.findUniqueOrThrow({ where: { id: gateway } })).syncKeyHash).toMatch(/^[0-9a-f]{64}$/);
    const other = key.slice(0, 10) + (key[10] === 'A' ? 'B' : 'A') + key.slice(11);
    for (const wrong of [other, '', 'jgs_', key.slice(0, -1), `jgs_${'a'.repeat(86)}`]) {
      expect(() => accountOfKey(wrong)).toThrow('This sync key does not work.');
      expect([(await flag(wrong)).status, (await pull(wrong)).status, (await push(wrong, { last: true })).status, (await exported(wrong)).status]).toEqual([401, 401, 401, 401]);
    }
  });

  it('the waiting check asks the database nothing', async () => {
    const key = await makeSyncKey(test.db, dave, gateway);
    now.db = new Proxy({}, { get: () => { throw new Error('the database was asked'); } });
    try {
      expect(await flag(key)).toMatchObject({ status: 200, body: { data: { flag: 0 } } });
    } finally {
      now.db = test.db;
    }
  });

  it('a new one ends the old, and one gateway an account has one', async () => {
    const old = await makeSyncKey(test.db, dave, gateway);
    const key = await makeSyncKey(test.db, dave, gateway);
    expect(await pull(old)).toMatchObject({ status: 410, body: { code: 'SYNC_REMOVED' } });
    expect((await gatewayOfKey(test.db, key)).id).toBe(gateway);
    const second = await addGateway(dave, 'gw_2');
    await expect(makeSyncKey(test.db, dave, second)).rejects.toThrow('Another of your gateways (gw_1) keeps the copy already');
    await expect(makeSyncKey(test.db, chloe, gateway)).rejects.toThrow('not in your account');
  });

  it('gets past the sign-in wall on the sync routes, and only there', async () => {
    const key = await makeSyncKey(test.db, dave, gateway);
    const through = async (path: string) => (await proxy(new NextRequest(`https://app.example.com${path}`, { headers: { Authorization: `Bearer ${key}` } }))).headers.get('x-middleware-next');
    expect([await through('/api/sync'), await through('/api/sync/flag'), await through('/api/sync/export')]).toEqual(['1', '1', '1']);
    expect([await through('/api/gateways'), await through('/api/synced')]).toEqual([null, null]);
  });
});

describe('how applications went', () => {
  const found = { type: 'found' as const, from: null, to: 'new', by: 'agent' as const, at: TIME, backfilled: false, fromEmail: false };
  const answered = { type: 'outcome' as const, from: null, to: 'interview', by: 'agent' as const, at: TIME, backfilled: false, fromEmail: true };

  it('the gateway’s answers and steps show here, without whose email they came from', async () => {
    await synced([job(1, { status: 'applied', outcome: 'interview', outcomeAt: TIME, history: [found, answered] })]);
    const id = await idOf(1);
    expect(await test.db.websiteJob.findUniqueOrThrow({ where: { id } })).toMatchObject({ outcome: 'interview', outcomeAt: new Date(TIME) });
    expect(await historyOf(id)).toEqual([{ ...found, email: null }, { ...answered, email: null }]);
  });

  it('an answer given on the phone shows at once and waits for the gateway', async () => {
    const key = await synced([job(1, { status: 'applied', outcome: null, outcomeAt: null, history: [found] })]);
    const id = await idOf(1);
    expect(await outcomeOf(id, { outcome: 'offer', at: TIME })).toMatchObject({ status: 200, body: { data: { outcome: 'offer' } } });
    expect(await actions(key)).toEqual([{ kind: 'job.outcome', url: job(1).url, body: { outcome: 'offer', at: TIME } }]);
    expect((await historyOf(id)).map((item: { type: string }) => item.type)).toEqual(['found', 'outcome']);
  });

  it('a gateway that knows no answers yet never wipes one out', async () => {
    const key = await synced([job(1, { status: 'applied', outcome: 'offer', outcomeAt: TIME })]);
    await push(key, { jobs: [job(1, { status: 'applied', note: 'From an older app' })], last: true });
    expect(await test.db.websiteJob.findUniqueOrThrow({ where: { id: await idOf(1) } })).toMatchObject({ outcome: 'offer', note: 'From an older app' });
  });

  describe('given on the phone while the app was too old for them', () => {
    const TOO_OLD = 'Your Job Gateway app does not know this change yet. Update the app on your computer.';
    const outcomeNow = async () => (await test.db.websiteJob.findUniqueOrThrow({ where: { id: await idOf(1) } })).outcome;
    /** The phone says interview, and an app from before answers refuses it. */
    async function refused(): Promise<{ key: string; change: string }> {
      const key = await synced([job(1, { status: 'applied' })]);
      await outcomeOf(await idOf(1), { outcome: 'interview', at: TIME });
      const change = ((await pull(key)).body.data.changes as { id: string }[])[0]!.id;
      await push(key, { handled: [{ id: change, refused: TOO_OLD }], jobs: [job(1, { status: 'applied' })], last: true });
      return { key, change };
    }
    const updated = job(1, { status: 'applied', note: 'From the updated app', outcome: null, outcomeAt: null, history: [found] });

    it('reach the app once it is updated, instead of being wiped by it', async () => {
      const { key } = await refused();
      expect(await outcomeNow()).toBe('interview');
      const before = (await flag(key)).body.data.flag;

      expect((await push(key, { jobs: [updated], last: true })).body.data).not.toHaveProperty('kept');
      expect(await outcomeNow()).toBe('interview');
      expect(await actions(key)).toEqual([{ kind: 'job.outcome', url: job(1).url, body: { outcome: 'interview', at: TIME } }]);
      expect((await flag(key)).body.data.flag).not.toBe(before);
      expect((await owner.changes()).body.data).toMatchObject({ waiting: 1, refused: [] });

      const [change] = (await pull(key)).body.data.changes as { id: string }[];
      await push(key, { handled: [{ id: change!.id, refused: null }], jobs: [{ ...updated, outcome: 'interview', outcomeAt: TIME, history: [found, { ...answered, by: 'owner', fromEmail: false }] }], last: true });
      expect(await test.db.websiteJob.findUniqueOrThrow({ where: { id: await idOf(1) } })).toMatchObject({ outcome: 'interview', note: 'From the updated app' });
      expect((await owner.changes()).body.data).toMatchObject({ waiting: 0, refused: [] });
    });

    it('also when the owner had closed the message about it', async () => {
      const { key, change } = await refused();
      await owner.dismiss(change);
      await push(key, { jobs: [updated], last: true });
      expect(await outcomeNow()).toBe('interview');
      expect(await actions(key)).toHaveLength(1);
    });

    it('go when the owner takes one back on the computer', async () => {
      const key = await synced([job(1, { status: 'applied', outcome: 'interview', outcomeAt: TIME, history: [found, answered] })]);
      await push(key, { jobs: [{ ...updated, history: [found, answered, { ...answered, from: 'interview', to: null }] }], last: true });
      expect(await outcomeNow()).toBeNull();
      expect(await actions(key)).toEqual([]);
    });

    it('are not asked for again when an app that knows them refuses', async () => {
      const key = await synced([job(1, { status: 'applied', outcome: null, outcomeAt: null, history: [found] })]);
      await outcomeOf(await idOf(1), { outcome: 'offer', at: TIME });
      const [change] = (await pull(key)).body.data.changes as { id: string }[];
      await push(key, { handled: [{ id: change!.id, refused: 'Job not found.' }], jobs: [updated], last: true });
      expect(await outcomeNow()).toBeNull();
      expect(await actions(key)).toEqual([]);
      expect((await owner.changes()).body.data.refused).toHaveLength(1);
    });
  });

  it('go with everything else when a gateway joins', async () => {
    const { body } = await owner.addJob({ url: job(1).url, title: 'Role 1', description: 'A listing long enough to be kept.', status: 'applied' });
    expect(body).toHaveProperty('data');
    await outcomeOf(body.data.id, { outcome: 'not_selected', at: TIME });
    const key = await makeSyncKey(test.db, dave, gateway);
    expect((await exported(key)).body.data.jobs[0]).toMatchObject({ outcome: 'not_selected', outcomeAt: TIME, history: [{ type: 'found' }, { type: 'status', to: 'applied' }, { type: 'outcome', to: 'not_selected' }] });
  });
});

describe('the first sync', () => {
  it('gives the gateway everything the account had, a page at a time', async () => {
    const { body } = await owner.addSite('https://jobs.example.com');
    for (let n = 0; n < 52; n += 1) {
      await test.db.websiteJob.create({ data: { userId: dave, url: job(n).url, text: 'x', dedupeKey: String(n), createdBy: 'agent', extracted: {}, sourceId: body.data.id } });
    }
    await owner.instruct('general', { instructions: 'Remote only' });
    const key = await makeSyncKey(test.db, dave, gateway);
    const first = (await exported(key)).body.data;
    const second = (await exported(key, first.nextCursor)).body.data;
    expect([first.sites.length, first.instructions, first.jobs.length]).toMatchObject([1, [{ target: 'general', instructions: 'Remote only' }], 50]);
    expect([second.sites, second.instructions, second.jobs.length, second.nextCursor]).toEqual([[], [], 2, null]);
    expect(new Set([...first.jobs, ...second.jobs].map((item: SyncJob) => item.url)).size).toBe(52);
  });

  it('holds the owner’s changes meanwhile, and gives up after ten minutes', async () => {
    const { body } = await owner.addSite('https://jobs.example.com');
    const key = await makeSyncKey(test.db, dave, gateway);
    expect(await owner.site(body.data.id, { name: 'New' })).toMatchObject({ status: 409, body: { code: 'FIRST_SYNC' } });
    await test.db.savedGateway.update({ where: { id: gateway }, data: { syncStartedAt: new Date(Date.now() - 11 * 60_000) } });
    expect((await owner.site(body.data.id, { name: 'New' })).status).toBe(200);
    expect(await push(key, { base: base([]), last: true })).toMatchObject({ status: 409, body: { code: 'FIRST_SYNC_RESTART' } });
    expect(await test.rows('website_sources')).toBe(1);
    await exported(key);
    expect((await push(key, { base: base([site('https://jobs.example.com', { name: 'New' })]), last: true })).status).toBe(200);
    expect((await exported(key)).status).toBe(409);
  });
});

describe('a long first sync', () => {
  it('may take as long as it needs while it goes on', async () => {
    const key = await makeSyncKey(test.db, dave, gateway);
    const minutesPass = (minutes: number) =>
      test.db.savedGateway.updateMany({ where: { id: gateway, syncStartedAt: { not: null } }, data: { syncStartedAt: new Date(Date.now() - minutes * 60_000) } });
    await exported(key);
    for (let n = 1; n <= 3; n += 1) {
      await minutesPass(9);
      expect((await push(key, { ...(n === 1 ? { base: base() } : {}), jobs: [job(n)], last: n === 3 })).status).toBe(200);
      const { syncStartedAt } = await test.db.savedGateway.findUniqueOrThrow({ where: { id: gateway } });
      expect(Date.now() - syncStartedAt!.getTime()).toBeLessThan(60_000);
    }
    expect(await test.rows('website_jobs')).toBe(3);
  });
});

describe('what the gateway sends', () => {
  it('becomes the copy, whole, and the same again when sent twice', async () => {
    const captures: SyncJob['captures'] = [{ stage: 'before_submit', draftVersion: 1, pageUrl: 'https://jobs.example.com/apply', fields: [{ label: 'Name', value: 'Ada' }] }];
    const jobs = [job(1, { draft: draft({ channel: 'form' }), captures }), job(2, { status: 'duplicate', duplicateOfUrl: job(1).url })];
    const key = await synced(jobs);
    const all = () => test.db.websiteJob.findMany({ where: { userId: dave }, orderBy: { url: 'asc' }, include: { captures: { select: { stage: true, fields: true } } }, omit: { updatedAt: true } });
    const before = await all();
    expect(before).toMatchObject([{ draftText: TEXT, draftVersion: 1, captures: [{ stage: 'before_submit', fields: captures[0]!.fields }] }, { status: 'duplicate', duplicateOfId: before[0]!.id }]);
    expect((await push(key, { base: base(), jobs, last: true })).body.data).toMatchObject({ sites: 1, jobs: 2 });
    expect(await all()).toEqual(before);
    expect((await test.db.savedGateway.findUniqueOrThrow({ where: { id: gateway } })).syncedAt).not.toBeNull();
  });

  it('takes away websites that are gone, and keeps their jobs', async () => {
    const key = await synced([job(1)]);
    await push(key, { base: base([site('https://other.example.com')]), last: true });
    expect((await test.db.websiteSource.findMany()).map((row) => row.url)).toEqual(['https://other.example.com']);
    expect((await test.db.websiteJob.findFirstOrThrow()).sourceId).toBeNull();
  });

  it('never touches another account', async () => {
    await test.db.websiteSource.create({ data: { userId: chloe, url: 'https://jobs.example.com', name: 'Chloe', createdBy: 'owner' } });
    await test.db.websiteJob.create({ data: { userId: chloe, url: job(1).url, text: 'Chloe', dedupeKey: 'x', createdBy: 'agent', extracted: {} } });
    const key = await synced([job(1)]);
    await push(key, { base: base([]), jobs: [job(1, { text: 'Dave' })], last: true });
    expect(await test.db.websiteSource.findMany()).toMatchObject([{ name: 'Chloe' }]);
    expect((await test.db.websiteJob.findMany({ orderBy: { text: 'asc' } })).map((row) => [row.userId, row.text])).toEqual([[chloe, 'Chloe'], [dave, 'Dave']]);
  });

  it('refuses what is not a website job’s', async () => {
    const key = await synced();
    const bad = [{ jobs: [{ ...job(1), url: 'javascript:alert(1)' }] }, { base: { sites: [], instructions: [{ target: 'whatsapp', instructions: 'x', sendPolicy: null, updatedAt: TIME }] } }];
    for (const body of bad) expect(await push(key, { ...body, last: true } as never)).toMatchObject({ status: 400, body: { code: 'VALIDATION_ERROR' } });
  });
});

describe('what the owner does on the copy', () => {
  it('shows at once, waits for the gateway in order, and tells it to look', async () => {
    const key = await synced([job(1, { draft: draft() }), job(2)]);
    const [first, second] = [await idOf(1), await idOf(2)];
    expect((await owner.sendBack(first, { version: 1, note: 'Shorter' })).body.data.draft).toMatchObject({ status: 'changes_requested', version: 2 });
    expect((await owner.approve(first, { version: 2 })).body.data.draft).toMatchObject({ status: 'approved', version: 3 });
    expect((await owner.job(second, { status: 'shortlisted' })).body.data.status).toBe('shortlisted');
    const added = await owner.addSite('https://new.example.com');
    expect((await owner.site(added.body.data.id, { sweepEveryHours: 1 })).status).toBe(200);
    await owner.instruct('web', { instructions: 'Remote only' });
    expect(await actions(key)).toEqual([
      { kind: 'draft.changes', url: job(1).url, body: { version: 1, note: 'Shorter' } },
      { kind: 'draft.approve', url: job(1).url, body: { version: 2 } },
      { kind: 'job.update', url: job(2).url, body: { status: 'shortlisted' } },
      { kind: 'site.add', url: 'https://new.example.com', body: { url: 'https://new.example.com' } },
      { kind: 'site.update', url: 'https://new.example.com', body: { sweepEveryHours: 1 } },
      { kind: 'instructions', target: 'web', body: { instructions: 'Remote only' } },
    ]);
    expect((await flag(key)).body.data.flag).toBe(6);
    expect((await owner.changes()).body.data).toEqual({ waiting: 6, newestAt: expect.any(String), refused: [] });
  });

  it('one that fails leaves no note and tells no one', async () => {
    const key = await synced([job(1, { draft: draft() })]);
    expect((await owner.approve(await idOf(1), { version: 9 })).status).toBe(409);
    expect((await owner.addSite('https://jobs.example.com')).status).toBe(409);
    expect((await owner.job('missing', { status: 'skipped' })).status).toBe(404);
    expect([await actions(key), now.raised]).toEqual([[], []]);
  });

  it('stands while the gateway has not done it, whatever older word it sends', async () => {
    const key = await synced([job(1), job(2)]);
    await owner.job(await idOf(1), { status: 'applied' });
    await owner.instruct('general', { instructions: 'Phone' });
    const siteId = (await test.db.websiteSource.findFirstOrThrow()).id;
    await owner.site(siteId, { name: 'Phone' });
    await owner.addSite('https://new.example.com');
    await push(key, { base: { sites: [site()], instructions: [{ target: 'general', instructions: 'Old', sendPolicy: null, updatedAt: TIME }] }, jobs: [job(1), job(2, { status: 'skipped' })], last: true });
    expect((await test.db.websiteJob.findMany({ orderBy: { url: 'asc' } })).map((row) => row.status)).toEqual(['applied', 'skipped']);
    expect((await test.db.websiteSource.findMany({ orderBy: { url: 'asc' } })).map((row) => row.name)).toEqual(['Phone', 'new.example.com']);
    expect((await test.db.websiteInstruction.findFirstOrThrow()).instructions).toBe('Phone');
  });

  it('is settled by the gateway’s answer: done goes away, refused is undone and explained', async () => {
    const key = await synced([job(1, { draft: draft() }), job(2)]);
    await owner.approve(await idOf(1), { version: 1 });
    await owner.job(await idOf(2), { status: 'applied' });
    const [approval, decision] = ((await pull(key)).body.data.changes as { id: string }[]).map((change) => change.id);
    await push(key, {
      handled: [{ id: approval!, refused: 'The draft changed since you saw it.' }, { id: decision!, refused: null }],
      jobs: [job(1, { draft: draft({ version: 2, text: 'New text' }) }), job(2, { status: 'applied' })],
      last: true,
    });
    expect(await test.db.websiteJob.findFirstOrThrow({ where: { url: job(1).url } })).toMatchObject({ draftStatus: 'pending', draftVersion: 2, draftText: 'New text' });
    expect(await actions(key)).toEqual([]);
    const { data } = (await owner.changes()).body;
    expect(data).toMatchObject({ waiting: 0, newestAt: null, refused: [{ id: approval, by: 'owner', kind: 'draft.approve', url: job(1).url, message: 'The draft changed since you saw it.' }] });
    now.userId = chloe;
    expect((await owner.dismiss(approval!)).status).toBe(404);
    now.userId = dave;
    expect((await owner.dismiss(approval!)).status).toBe(204);
    expect((await owner.changes()).body.data.refused).toEqual([]);
  });

  it('a gateway cannot settle another account’s changes', async () => {
    const key = await synced([job(1)]);
    await owner.job(await idOf(1), { status: 'applied' });
    const { id } = await test.db.websiteChange.findFirstOrThrow();
    const theirs = await makeSyncKey(test.db, chloe, await addGateway(chloe, 'gw_3'));
    await push(theirs, { handled: [{ id, refused: null }], last: true });
    expect(await actions(key)).toHaveLength(1);
  });
});

describe('an agent while the gateway is away', () => {
  const LISTING = { title: 'Engineer', description: 'A listing long enough to be kept.' };
  let agentKey: string;
  const agent = {
    jobs: async (query = '') => read(await (await import('@/app/api/v1/jobs/route')).GET(request(`v1/jobs${query}`, 'GET', undefined, agentKey))),
    report: async (body: unknown) => read(await (await import('@/app/api/v1/jobs/route')).POST(request('x', 'POST', body, agentKey))),
    job: async (id: string, body: unknown) => read(await (await import('@/app/api/v1/jobs/[id]/route')).PATCH(request('x', 'PATCH', body, agentKey), at(id))),
    draft: async (id: string, body: unknown) => read(await (await import('@/app/api/v1/jobs/[id]/draft/route')).PUT(request('x', 'PUT', body, agentKey), at(id))),
    form: async (id: string, body: unknown) => read(await (await import('@/app/api/v1/jobs/[id]/draft/capture/route')).PUT(request('x', 'PUT', body, agentKey), at(id))),
    sent: async (id: string, version: number) => read(await (await import('@/app/api/v1/jobs/[id]/draft/sent/route')).POST(request('x', 'POST', { version }, agentKey), at(id))),
    check: async (id: string, body: unknown) => read(await (await import('@/app/api/v1/sources/[id]/checks/route')).POST(request('x', 'POST', body, agentKey), at(id))),
  };
  const silentFor = (hours: number) => test.db.savedGateway.update({ where: { id: gateway }, data: { syncedAt: new Date(Date.now() - hours * 3_600_000) } });
  const runEnds = () => test.db.agentKey.updateMany({ data: { runStartedAt: new Date(Date.now() - 2 * 3_600_000) } });
  const kinds = async (key: string) => (await actions(key)).map((action) => action.kind);

  beforeEach(async () => {
    agentKey = (await read(await (await import('@/app/api/agent-key/route')).POST())).body.data.key;
  });

  it('works from a day of silence on, and is sent to the gateway again once that is back', async () => {
    const key = await synced([job(1)]);
    await silentFor(23.9);
    expect(await agent.jobs()).toMatchObject({ status: 409, body: { code: 'USE_GATEWAY' } });
    await silentFor(24);
    expect((await agent.jobs()).status).toBe(200);
    await push(key, { base: base(), last: true });
    expect(await agent.jobs()).toMatchObject({ status: 409, body: { code: 'USE_GATEWAY' } });
    expect(await agent.report({ url: 'https://jobs.example.com/late', ...LISTING })).toMatchObject({ status: 409, body: { code: 'USE_GATEWAY' } });
  });

  it('keeps to the limit of an account without a gateway', async () => {
    await synced([], [site('https://jobs.example.com', { sweepEveryHours: 24 })]);
    await silentFor(30);
    expect((await agent.jobs()).status).toBe(200);
    await runEnds();
    expect(await agent.jobs()).toMatchObject({ status: 429, body: { code: 'RUN_LIMIT' } });
  });

  it('everything it did waits for the gateway in order, and no older word undoes it', async () => {
    const key = await synced();
    await silentFor(30);
    const siteId = (await test.db.websiteSource.findFirstOrThrow()).id;
    const url = 'https://jobs.example.com/new';
    const { id } = (await agent.report({ url, ...LISTING, sourceId: siteId, postedAt: TIME })).body.data;
    expect((await agent.report({ url, ...LISTING })).status).toBe(200);
    await agent.draft(id, { channel: 'form', to: 'Acme', text: TEXT });
    expect((await agent.form(id, { version: 1, stage: 'before_submit', pageUrl: url, fields: [{ label: 'Name', value: 'Ada' }] })).status).toBe(200);
    await agent.job(id, { status: 'shortlisted' });
    await agent.check(siteId, { note: 'One job' });
    expect((await pull(key)).body.data).toMatchObject({ more: false, held: false });
    expect((await actions(key))[0]).toEqual({ kind: 'job.report', url, siteUrl: 'https://jobs.example.com', body: { ...LISTING, status: 'new', postedAt: TIME } });
    expect(await kinds(key)).toEqual(['job.report', 'draft.save', 'draft.form', 'job.update', 'site.check']);
    expect(((await pull(key)).body.data.changes as { by: string }[]).every((change) => change.by === 'agent')).toBe(true);
    // None of this is the owner's, so their page does not count it.
    expect((await owner.changes()).body.data).toMatchObject({ waiting: 0, newestAt: null });

    await push(key, { base: base([]), last: true });
    expect(await test.db.websiteJob.findFirstOrThrow({ where: { url } })).toMatchObject({ status: 'shortlisted', draftStatus: 'pending', draftVersion: 1 });
    expect((await test.db.websiteSource.findFirstOrThrow()).lastCheckNote).toBe('One job');
  });

  it('checks a draft’s version here, and leaves it out of what waits for the gateway, whose older apps refuse the field', async () => {
    const key = await synced([job(1)]);
    await silentFor(30);
    const id = await idOf(1);
    expect((await agent.draft(id, { channel: 'email', to: 'hr@example.com', text: TEXT, version: 0 })).status).toBe(200);
    const mcp = await read(await (await import('@/app/api/mcp/route')).POST(new Request('https://app.example.com/api/mcp', {
      method: 'POST',
      headers: { Authorization: `Bearer ${agentKey}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'save_draft', arguments: { id, channel: 'email', to: 'hr@example.com', text: `${TEXT} Again.`, version: 1 } } }),
    })));
    expect(mcp.status).toBe(200);
    expect(mcp.body.result.isError).toBeUndefined();

    const saves = (await actions(key)).filter((action) => action.kind === 'draft.save');
    expect(saves).toHaveLength(2);
    const olderGateway = saveDraftBodySchema.omit({ version: true }).strict();
    for (const action of saves) {
      expect(action.body).not.toHaveProperty('version');
      expect(olderGateway.safeParse(action.body).success).toBe(true);
    }
  });

  it('is given only the drafts approved since, so the gateway’s agent and it never send the same one', async () => {
    await synced([job(1, { draft: draft({ status: 'approved', version: 2, approvedAt: new Date(Date.now() - 48 * 3_600_000).toISOString() }) }), job(2, { draft: draft() })]);
    await silentFor(30);
    expect((await agent.jobs('?draft=approved')).body.data.items).toEqual([]);
    await owner.approve(await idOf(2), { version: 1 });
    expect((await agent.jobs('?draft=approved')).body.data.items.map((item: { post: { url: string } }) => item.post.url)).toEqual([job(2).url]);
  });

  it('may still record what it sent after the gateway came back, which hears of the approval only then', async () => {
    const key = await synced([job(1, { draft: draft() }), job(2)]);
    await silentFor(30);
    await agent.jobs();
    await owner.approve(await idOf(1), { version: 1 });
    await owner.job(await idOf(2), { status: 'skipped' });
    const held = (await pull(key)).body.data;
    expect(held).toMatchObject({ held: true, changes: [{ action: { kind: 'job.update', url: job(2).url } }] });
    await push(key, { handled: [{ id: held.changes[0].id, refused: null }], base: base(), jobs: [job(1, { draft: draft() })], last: true });

    expect((await agent.jobs()).body.code).toBe('USE_GATEWAY');
    now.raised = [];
    expect((await agent.sent(await idOf(1), 2)).body.data.draft).toMatchObject({ status: 'sent', version: 3 });
    expect(now.raised).toEqual([dave]);
    expect(await kinds(key)).toEqual(['draft.approve', 'draft.sent']);
  });

  it('that never sends it leaves it to the gateway once its run is over', async () => {
    const key = await synced([job(1, { draft: draft() })]);
    await silentFor(30);
    await agent.jobs();
    await owner.approve(await idOf(1), { version: 1 });
    expect(await kinds(key)).toEqual([]);
    await runEnds();
    expect((await pull(key)).body.data.held).toBe(false);
    expect(await kinds(key)).toEqual(['draft.approve']);
  });

  it('does the same through its MCP tools, and is turned away there too', async () => {
    const key = await synced([job(1, { draft: draft({ status: 'approved', version: 2 }) })]);
    const { POST } = await import('@/app/api/mcp/route');
    const tool = async (name: string, args: object) =>
      read(
        await POST(
          new Request('https://app.example.com/api/mcp', {
            method: 'POST',
            headers: { Authorization: `Bearer ${agentKey}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
          }),
        ),
      );
    expect(await tool('list_jobs', {})).toMatchObject({ status: 409, body: { code: 'USE_GATEWAY' } });
    await silentFor(30);
    await tool('report_job', { url: job(2).url, ...LISTING });
    await push(key, { base: base(), last: true });
    expect((await tool('list_jobs', {})).body.result).toMatchObject({ isError: true, content: [{ text: expect.stringContaining('USE_GATEWAY') }] });
    expect((await tool('mark_draft_sent', { id: await idOf(1), version: 2 })).body.result.isError).toBeUndefined();
    expect(await kinds(key)).toEqual(['job.report', 'draft.sent']);
  });

  it('sends a long time’s work in parts', async () => {
    const key = await synced();
    const action = (n: number) => ({ kind: 'job.report', url: job(n).url, siteUrl: null, body: { title: 'Engineer', description: 'x'.repeat(19_000), status: 'new' } });
    await test.db.websiteChange.createMany({ data: Array.from({ length: 150 }, (_, n) => ({ userId: dave, by: 'agent', action: action(n), at: new Date(Date.now() + n) })) });
    const first = (await pull(key)).body.data;
    expect(first.more).toBe(true);
    await push(key, { handled: first.changes.map((change: { id: string }) => ({ id: change.id, refused: null })), last: true });
    const second = (await pull(key)).body.data;
    expect([second.more, first.changes.length + second.changes.length]).toEqual([false, 150]);
  });
});

describe('without and after a copy', () => {
  it('an account with no copy notes nothing, and keeps the limits of one without a gateway', async () => {
    const { body } = await owner.addSite('https://jobs.example.com');
    expect((await owner.site(body.data.id, { sweepEveryHours: 1 })).status).toBe(400);
    expect((await owner.site(body.data.id, { sweepEveryHours: 12 })).status).toBe(200);
    expect([await test.rows('website_changes'), now.raised]).toEqual([0, []]);
  });

  it('the hosted agent is sent to the gateway once that holds the jobs, and not before', async () => {
    const { key: agentKey } = (await read(await (await import('@/app/api/agent-key/route')).POST())).body.data;
    const jobs = async () => read(await (await import('@/app/api/v1/jobs/route')).GET(request('v1/jobs', 'GET', undefined, agentKey)));
    expect((await jobs()).status).toBe(200);
    await synced();
    expect(await jobs()).toMatchObject({ status: 409, body: { code: 'USE_GATEWAY' } });
    expect(await owner.addJob({ url: 'https://jobs.example.com/new', title: 'Engineer', description: 'A listing long enough to be kept.' })).toMatchObject({ status: 409, body: { code: 'USE_GATEWAY' } });
  });

  it('removing the gateway leaves the copy as the only data, under those limits', async () => {
    const key = await synced([job(1)], [site('https://a.example.com', { sweepEveryHours: 1 }), site('https://b.example.com', { sweepEveryHours: 48 })]);
    await owner.job(await idOf(1), { status: 'applied' });
    await removeGateway(test.db, dave, gateway);
    expect((await pull(key)).status).toBe(410);
    expect((await test.db.websiteSource.findMany({ orderBy: { url: 'asc' } })).map((row) => row.sweepEveryHours)).toEqual([12, 24]);
    expect([await test.rows('website_jobs'), await test.rows('website_changes')]).toEqual([1, 0]);
    expect((await owner.job(await idOf(1), { status: 'skipped' })).status).toBe(200);
  });

  it('stopping the copy deletes it, but never what was here before a first sync was done', async () => {
    await owner.addSite('https://jobs.example.com');
    const unfinished = await makeSyncKey(test.db, dave, gateway);
    await stopCopy(test.db, dave, gateway);
    expect((await pull(unfinished)).status).toBe(410);
    expect(await test.rows('website_sources')).toBe(1);

    const key = await synced([job(1)]);
    await owner.job(await idOf(1), { status: 'applied' });
    await owner.instruct('general', { instructions: 'x' });
    await stopCopy(test.db, dave, gateway);
    expect((await pull(key)).status).toBe(410);
    for (const table of ['website_jobs', 'website_sources', 'website_instructions', 'website_changes'] as const) expect(await test.rows(table)).toBe(0);
    await expect(stopCopy(test.db, dave, gateway)).rejects.toThrow('keeps no copy here');
  });
});
