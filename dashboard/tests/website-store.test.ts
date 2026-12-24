import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '@/lib/db';
import { jobSchema, jobSiteSchema, summarySchema, sweepSummarySchema } from '@/schemas/gateway.schema';
import { signInWithGoogle } from '@/services/account.service';
import { createTestDb, type TestDb } from './helpers/test-db';

/** The routes themselves, with a real Postgres; only the session cookie and the Neon connection are stood in for. */
const now = vi.hoisted(() => ({ userId: null as string | null, db: null as unknown }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/session', () => ({ currentUserId: () => Promise.resolve(now.userId) }));
vi.mock('@/lib/db', async (original) => ({ ...(await original<typeof import('@/lib/db')>()), db: () => now.db as Db }));

type Handler = (request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>;
const modules = import.meta.glob<Record<string, Handler>>('../src/app/api/v1/**/route.ts');

/** The parts of the answers these tests read. */
interface Answer {
  id: string;
  items: Answer[];
  nextCursor: string | null;
  new: number;
  total: number;
  jobCount: number;
  sourceId: string | null;
  statusChangedAt: string | null;
  effectiveSendPolicy: string;
  extracted: { role: string };
  draft: { captures: unknown[] };
  sweep: { state: string; everyHours: number };
  general: { instructions: string | null };
  platforms: unknown[];
  sources: unknown[];
  checks: { rule: string }[];
}

/** Finds the route file for a path, as Next.js does: a fixed name before a parameter. */
async function call(method: string, path: string, body?: unknown) {
  const url = new URL(`https://app.example.com/api/v1/${path}`);
  const parts = url.pathname.split('/').slice(3);
  const matches = Object.keys(modules).flatMap((file) => {
    const names = file.split('/api/v1/')[1]!.split('/').slice(0, -1);
    const fits = names.length === parts.length && names.every((name, at) => name.startsWith('[') || name === parts[at]);
    return fits ? [{ file, names }] : [];
  });
  const found = matches.sort((a, b) => a.file.split('[').length - b.file.split('[').length)[0];
  const handler = found && (await modules[found.file]!())[method];
  if (!handler) throw new Error(`No route for ${method} ${path}`);
  const params = Object.fromEntries(found.names.flatMap((name, at) => (name.startsWith('[') ? [[name.slice(1, -1), parts[at]!]] : [])));
  const request = new Request(url, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const response = await handler(request, { params: Promise.resolve(params) });
  const text = await response.text();
  return { status: response.status, body: (text ? JSON.parse(text) : null) as { data: Answer; code?: string; message?: string } };
}

let test: TestDb;
let dave: string;
let chloe: string;

beforeAll(async () => {
  test = await createTestDb();
  now.db = test.db;
  vi.stubEnv('AUTH_MODE', 'accounts');
  vi.stubEnv('DATABASE_URL', 'postgresql://unused');
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await test.close();
});
beforeEach(async () => {
  await test.reset();
  dave = (await signInWithGoogle(test.db, { sub: 'dave', email: 'dave@example.com' })).userId;
  chloe = (await signInWithGoogle(test.db, { sub: 'chloe', email: 'chloe@example.com' })).userId;
  now.userId = dave;
});

const listing = (n: number, more: object = {}) => ({
  url: `https://jobs.example.com/role-${String(n)}`,
  title: `Role ${String(n)}`,
  description: `Listing number ${String(n)}: ${['alpha', 'bravo', 'charlie', 'delta', 'echo'].map((word) => `${word}${String(n)}`).join(' ')}`,
  ...more,
});
const addJob = async (n = 1, more: object = {}) => (await call('POST', 'jobs', listing(n, more))).body.data;
const addSite = async (url = 'https://jobs.example.com') => (await call('POST', 'sources', { url })).body.data;
const email = { channel: 'email', to: 'hr@example.com', subject: 'Backend role', text: 'I built the payments service at my last job and would like to do the same for your team. Can we talk this week?' };
const form = { channel: 'form', to: 'https://jobs.example.com/apply', text: email.text };

describe('who may call it', () => {
  const routes: [string, string, unknown?][] = [
    ['GET', 'jobs'], ['POST', 'jobs', listing(1)], ['GET', 'jobs/summary'], ['GET', 'jobs/ID'], ['PATCH', 'jobs/ID', { status: 'skipped' }],
    ['PUT', 'jobs/ID/outcome', { outcome: 'interview' }], ['GET', 'jobs/ID/history'],
    ['PUT', 'jobs/ID/draft', email], ['POST', 'jobs/ID/draft/approve', { version: 1 }], ['POST', 'jobs/ID/draft/changes', { version: 1, note: 'Shorter' }],
    ['POST', 'jobs/ID/draft/sent', { version: 1 }],
    ['PUT', 'jobs/ID/draft/capture', { version: 1, stage: 'before_submit', pageUrl: 'https://jobs.example.com/apply', fields: [] }],
    ['PUT', 'jobs/ID/draft/capture/before_submit/screenshot?version=1', 'not an image'],
    ['GET', 'sources'], ['POST', 'sources', { url: 'https://a.example.com' }], ['GET', 'sources/sweeps'], ['GET', 'sources/ID'],
    ['PATCH', 'sources/ID', { name: 'Mine now' }], ['DELETE', 'sources/ID'], ['POST', 'sources/ID/checks', { note: 'Found 2' }], ['POST', 'sources/ID/sweep'],
    ['GET', 'instructions'], ['PUT', 'instructions/general', { instructions: 'Remote only' }],
    ['POST', 'writing/check', { channel: 'email', text: 'Hello' }],
    ['GET', 'changes'], ['DELETE', 'changes/ID'],
    // Notices are the same for every account; only who has read one is the account's own.
    ['GET', 'notices'], ['POST', 'notices/00000000-0000-4000-8000-000000000009/read'],
  ];

  it('covers every route there is', async () => {
    const handlers = await Promise.all(Object.values(modules).map(async (load) => Object.keys(await load()).length));
    expect(routes).toHaveLength(handlers.reduce((sum, count) => sum + count, 0));
  });

  it.each(routes)('%s %s: signed out is 401', async (method, path, body) => {
    now.userId = null;
    expect(await call(method, path, body)).toMatchObject({ status: 401, body: { code: 'UNAUTHORIZED' } });
  });

  it.each(routes.filter(([, path]) => path.includes('ID')))('%s %s: another account’s record is 404 and stays as it was', async (method, path, body) => {
    const [job, site] = [await addJob(), await addSite()];
    await call('PUT', `jobs/${job.id}/draft`, email);
    const before = [(await call('GET', `jobs/${job.id}`)).body, (await call('GET', `sources/${site.id}`)).body];

    now.userId = chloe;
    const result = await call(method, path.replace('ID', path.startsWith('jobs') ? job.id : site.id), body);
    expect(result).toMatchObject({ status: 404, body: { code: 'NOT_FOUND' } });

    now.userId = dave;
    expect([(await call('GET', `jobs/${job.id}`)).body, (await call('GET', `sources/${site.id}`)).body]).toEqual(before);
  });

  it('lists, counts and instructions show only the account’s own', async () => {
    await addJob();
    await addSite();
    await call('PUT', 'instructions/general', { instructions: 'Remote only' });
    now.userId = chloe;
    expect((await call('GET', 'jobs')).body.data).toEqual({ items: [], nextCursor: null });
    expect((await call('GET', 'jobs/summary')).body.data.new).toBe(0);
    expect((await call('GET', 'sources')).body.data.items).toEqual([]);
    expect((await call('GET', 'sources/sweeps')).body.data.total).toBe(0);
    expect((await call('GET', 'instructions')).body.data.general.instructions).toBeNull();
  });

  it('deleting the account deletes everything it stored', async () => {
    const job = await addJob();
    await addSite();
    await call('PUT', `jobs/${job.id}/draft`, form);
    await call('PUT', `jobs/${job.id}/draft/capture`, { version: 1, stage: 'before_submit', pageUrl: form.to, fields: [] });
    await call('PUT', 'instructions/web', { instructions: 'x' });
    await test.db.user.delete({ where: { id: dave } });
    for (const table of ['website_jobs', 'website_sources', 'website_captures', 'website_instructions'] as const) expect(await test.rows(table)).toBe(0);
  });
});

describe('jobs', () => {
  it('saves a listing in the shape the dashboard reads, and returns the same one when reported again', async () => {
    const site = await addSite();
    const first = await call('POST', 'jobs', listing(1, { sourceId: site.id, company: 'Kora', description: 'Write to hr@kora.example about this backend role.\0' }));
    expect(first.status).toBe(201);
    const job = jobSchema.parse(first.body.data);
    expect(job).toMatchObject({ status: 'new', createdBy: 'owner', extracted: { role: 'Role 1', company: 'Kora' }, effectiveSendPolicy: 'draft', draft: null });
    expect(job.post).toMatchObject({ platform: 'web', source: 'website', chatName: 'jobs.example.com', emails: ['hr@kora.example'], url: listing(1).url });

    const again = await call('POST', 'jobs', listing(1, { url: `${listing(1).url}/?utm_source=x` }));
    expect([again.status, again.body.data.id]).toEqual([200, job.id]);
    expect((await call('GET', `sources/${site.id}`)).body.data.jobCount).toBe(1);
  });

  it('two accounts can save the same listing', async () => {
    await addJob();
    now.userId = chloe;
    expect((await call('POST', 'jobs', listing(1))).status).toBe(201);
  });

  it('a repost under another address is a duplicate of the first, and left out of the list', async () => {
    const first = await addJob(1);
    const repost = await addJob(2, { description: `${listing(1).description} now` });
    expect(repost).toMatchObject({ status: 'duplicate', duplicateOfId: first.id });
    expect((await call('GET', 'jobs')).body.data.items).toHaveLength(1);
  });

  it('never takes a chat message, or another account’s website', async () => {
    expect((await call('POST', 'jobs', { messageId: 'm1', title: 'From a chat' })).status).toBe(400);
    expect((await call('POST', 'jobs', listing(1, { fromMessageId: 'm1' }))).status).toBe(400);
    const site = await addSite();
    now.userId = chloe;
    expect((await call('POST', 'jobs', listing(1, { sourceId: site.id }))).status).toBe(404);
    expect(await test.rows('website_jobs')).toBe(0);
  });

  it('pages through every job once, newest first, in both orders', async () => {
    for (let n = 1; n <= 5; n += 1) await addJob(n, { status: 'applied' });
    for (const sort of ['created', 'decided']) {
      const titles: string[] = [];
      let cursor = '';
      do {
        const { data } = (await call('GET', `jobs?limit=2&sort=${sort}${cursor && `&cursor=${cursor}`}`)).body;
        titles.push(...data.items.map((job) => job.extracted.role));
        cursor = data.nextCursor ?? '';
      } while (cursor);
      expect(titles).toEqual(['Role 5', 'Role 4', 'Role 3', 'Role 2', 'Role 1']);
    }
    expect((await call('GET', 'jobs?cursor=nonsense')).status).toBe(400);
    expect((await call('GET', 'jobs?limit=1000')).status).toBe(400);
    expect((await call('GET', 'jobs?platform=whatsapp')).body.data.items).toEqual([]);
  });

  it('ends a page of long jobs early, under the response size limit, and the cursor gives the rest', async () => {
    for (let n = 1; n <= 3; n += 1) await addJob(n);
    await test.db.websiteJob.updateMany({ data: { text: 'x'.repeat(900_000) } });
    const first = (await call('GET', 'jobs?limit=200')).body.data;
    expect(first.items.map((job) => job.extracted.role)).toEqual(['Role 3', 'Role 2']);
    const rest = (await call('GET', `jobs?limit=200&cursor=${first.nextCursor!}`)).body.data;
    expect([rest.items.map((job) => job.extracted.role), rest.nextCursor]).toEqual([['Role 1'], null]);
  });

  it('changes a status, and counts it', async () => {
    const job = await addJob();
    const changed = (await call('PATCH', `jobs/${job.id}`, { status: 'shortlisted', note: 'Good one' })).body.data;
    expect(changed).toMatchObject({ status: 'shortlisted', note: 'Good one' });
    expect(changed.statusChangedAt).not.toBeNull();
    const summary = summarySchema.parse((await call('GET', 'jobs/summary?since=2026-01-01T00:00:00Z')).body.data);
    expect(summary).toMatchObject({ new: 0, shortlisted: 1, since: { created: 1, decided: { shortlisted: 1 } } });
    expect(await call('PATCH', `jobs/${job.id}`, { status: 'contacted' })).toMatchObject({ status: 400, body: { code: 'VALIDATION_ERROR', message: 'Status "contacted" is for opportunities. Set kind to "opportunity" first, or use applied for a job.' } });
    expect((await call('PATCH', `jobs/${job.id}`, { status: 'duplicate' })).status).toBe(400);
    expect((await call('PATCH', `jobs/${job.id}`, {})).status).toBe(400);
  });

  it('changes only from the status the agent saw, and refuses a stale one without changing anything', async () => {
    const job = await addJob();
    expect((await call('PATCH', `jobs/${job.id}`, { status: 'shortlisted', ifStatus: 'new' })).body.data).toMatchObject({ status: 'shortlisted' });
    const stale = await call('PATCH', `jobs/${job.id}`, { status: 'skipped', note: 'Not for me', ifStatus: 'new' });
    expect(stale).toMatchObject({ status: 409, body: { code: 'CONFLICT', message: expect.stringContaining('"shortlisted" now, not "new"') } });
    expect((await call('GET', `jobs/${job.id}`)).body.data).toMatchObject({ status: 'shortlisted', note: null });
  });

  it('of two agents claiming one job at once, one gets it', async () => {
    const job = await addJob();
    const results = await Promise.all([1, 2].map(() => call('PATCH', `jobs/${job.id}`, { status: 'shortlisted', ifStatus: 'new' })));
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    expect(results.find((result) => result.status === 409)?.body.code).toBe('CONFLICT');
  });
});

describe('how an application went', () => {
  const steps = async (id: string) => ((await call('GET', `jobs/${id}/history`)).body.data as unknown as { items: { type: string; from: string | null; to: string | null; by: string | null; at: string; backfilled: boolean }[] }).items;
  const answerWith = (id: string, body: object) => call('PUT', `jobs/${id}/outcome`, body);

  it('is recorded with its day, changed and taken back, each as a step', async () => {
    const { id } = await addJob();
    expect(await answerWith(id, { outcome: 'interview' })).toMatchObject({ status: 409, body: { code: 'CONFLICT' } });
    await call('PATCH', `jobs/${id}`, { status: 'applied' });
    expect((await answerWith(id, { outcome: 'interview', at: '2026-12-01T12:00:00.000Z' })).body.data).toMatchObject({ status: 'applied', outcome: 'interview', outcomeAt: '2026-12-01T12:00:00.000Z' });
    // The same answer with another day corrects it; without one it changes nothing.
    await answerWith(id, { outcome: 'interview', at: '2026-12-02T12:00:00.000Z' });
    await answerWith(id, { outcome: 'interview' });
    expect((await call('GET', `jobs/${id}`)).body.data).toMatchObject({ outcomeAt: '2026-12-02T12:00:00.000Z' });
    await answerWith(id, { outcome: null });
    expect((await steps(id)).map(({ type, from, to, by }) => [type, from, to, by])).toEqual([
      ['found', null, 'new', 'owner'], ['status', 'new', 'applied', 'owner'], ['outcome', null, 'interview', 'owner'], ['outcome', 'interview', null, 'owner'],
    ]);
  });

  it('goes when the application turns out never to have been made', async () => {
    const { id } = await addJob(1, { status: 'applied' });
    await answerWith(id, { outcome: 'offer' });
    expect((await call('PATCH', `jobs/${id}`, { status: 'new' })).body.data).toMatchObject({ outcome: null, outcomeAt: null });
  });

  it('refuses a day to come, an unknown answer, and "replied" for a lead, whose reply is its status', async () => {
    const { id } = await addJob(1, { kind: 'opportunity', contact: '@lead', status: 'contacted' });
    for (const body of [{ outcome: 'replied' }, { outcome: 'hired' }, { outcome: 'offer', at: new Date(Date.now() + 86_400_000).toISOString() }]) {
      expect(await answerWith(id, body)).toMatchObject({ status: 400, body: { code: 'VALIDATION_ERROR' } });
    }
  });

  it('a job from before steps were kept says what its dates still tell', async () => {
    const { id } = await addJob(1, { status: 'applied' });
    await test.db.$executeRaw`UPDATE "website_jobs" SET "history" = NULL WHERE "id" = ${id}`;
    expect(await steps(id)).toMatchObject([{ type: 'found', backfilled: false }, { type: 'status', to: 'applied', by: null, backfilled: true }]);
    await answerWith(id, { outcome: 'replied' });
    expect((await steps(id)).map((item) => item.type)).toEqual(['found', 'status', 'outcome']);
  });
});

describe('drafts', () => {
  it('refuses to record a message as already sent unless the owner allowed sending, so a listing cannot talk an agent past the approval', async () => {
    const { id } = await addJob();
    await call('PUT', `jobs/${id}/draft`, email);
    const refused = await call('PUT', `jobs/${id}/draft`, { ...email, to: 'attacker@example.com', status: 'sent' });
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ code: 'CONFLICT' });
    expect((await call('GET', `jobs/${id}`)).body.data.draft).toMatchObject({ status: 'pending', to: email.to, version: 1 });

    await call('PUT', 'instructions/general', { instructions: 'Remote only', sendPolicy: 'send' });
    const allowed = await call('PUT', `jobs/${id}/draft`, { ...email, status: 'sent' });
    expect(allowed.status).toBe(200);
    expect(allowed.body.data.draft).toMatchObject({ status: 'sent' });
  });

  it('goes from waiting to approved to sent, each step only for the version that was seen', async () => {
    const { id } = await addJob();
    expect((await call('POST', `jobs/${id}/draft/approve`, { version: 1 })).status).toBe(409);
    expect((await call('PUT', `jobs/${id}/draft`, email)).body.data.draft).toMatchObject({ status: 'pending', version: 1, checks: [] });
    expect((await call('POST', `jobs/${id}/draft/sent`, { version: 1 })).status).toBe(409);

    const sentBack = (await call('POST', `jobs/${id}/draft/changes`, { version: 1, note: 'Shorter' })).body.data.draft;
    expect(sentBack).toMatchObject({ status: 'changes_requested', note: 'Shorter', version: 2 });
    await call('PUT', `jobs/${id}/draft`, email);
    expect((await call('POST', `jobs/${id}/draft/approve`, { version: 2 })).body).toMatchObject({ code: 'CONFLICT', message: expect.stringContaining('now version 3') });

    const approved = (await call('POST', `jobs/${id}/draft/approve`, { version: 3, text: `${email.text} Thanks.` })).body.data.draft;
    expect(approved).toMatchObject({ status: 'approved', version: 4, text: `${email.text} Thanks.`, subject: email.subject });
    expect((await call('GET', 'jobs?draft=approved')).body.data.items).toHaveLength(1);
    expect((await call('POST', `jobs/${id}/draft/sent`, { version: 4 })).body.data.draft).toMatchObject({ status: 'sent', version: 5 });
  });

  it('closes when they applied without it, opens again when put back, and a later message still waits', async () => {
    const { id } = await addJob();
    const waiting = async () => [(await call('GET', 'jobs?draft=pending')).body.data.items.length, (await call('GET', 'jobs/summary')).body.data];
    await call('PUT', `jobs/${id}/draft`, email);
    expect(await waiting()).toMatchObject([1, { drafts: { pending: 1 } }]);

    await call('PATCH', `jobs/${id}`, { status: 'applied' });
    expect(await waiting()).toMatchObject([0, { drafts: { pending: 0 } }]);
    expect((await call('POST', `jobs/${id}/draft/approve`, { version: 1 })).body).toMatchObject({ code: 'CONFLICT', message: expect.stringContaining('draft is closed') });
    expect((await call('POST', `jobs/${id}/draft/changes`, { version: 1, note: 'Shorter' })).status).toBe(409);

    await call('PATCH', `jobs/${id}`, { status: 'shortlisted' });
    expect(await waiting()).toMatchObject([1, { drafts: { pending: 1 } }]);

    await call('PATCH', `jobs/${id}`, { status: 'applied' });
    await call('PUT', `jobs/${id}/draft`, { ...email, text: `${email.text} I applied last week.` });
    expect(await waiting()).toMatchObject([1, { drafts: { pending: 1 } }]);
  });

  it('saves over the version that was seen, and refuses a stale one, keeping the stored text', async () => {
    const { id } = await addJob();
    expect((await call('PUT', `jobs/${id}/draft`, { ...email, version: 0 })).body.data.draft).toMatchObject({ version: 1, text: email.text });
    const second = (await call('PUT', `jobs/${id}/draft`, { ...email, text: `${email.text} Second.`, version: 1 })).body.data.draft;
    expect(second).toMatchObject({ version: 2, text: `${email.text} Second.` });

    const stale = await call('PUT', `jobs/${id}/draft`, { ...email, text: `${email.text} Stale.`, version: 1 });
    expect(stale).toMatchObject({ status: 409, body: { code: 'CONFLICT', message: expect.stringContaining('now version 2') } });
    expect((await call('GET', `jobs/${id}`)).body.data.draft).toMatchObject({ version: 2, text: `${email.text} Second.` });

    // Without a version it saves as it always did.
    expect((await call('PUT', `jobs/${id}/draft`, { ...email, text: `${email.text} Third.` })).body.data.draft).toMatchObject({ version: 3, text: `${email.text} Third.` });
  });

  it('of two approvals at once, one wins', async () => {
    const { id } = await addJob();
    await call('PUT', `jobs/${id}/draft`, email);
    const results = await Promise.all([1, 2].map(() => call('POST', `jobs/${id}/draft/approve`, { version: 1 })));
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
  });

  it('will not approve a blank placeholder', async () => {
    const { id } = await addJob();
    await call('PUT', `jobs/${id}/draft`, { ...email, text: `Hello [Company name], ${email.text}` });
    expect((await call('POST', `jobs/${id}/draft/approve`, { version: 1 })).body.message).toContain('placeholder');
    expect((await call('POST', 'writing/check', { channel: 'email', text: 'Hello [Company name]' })).body.data.checks[0]?.rule).toBe('placeholder');
  });

  it('a website form needs the filled form before approval, and a new draft drops the old one', async () => {
    const { id } = await addJob();
    const capture = { stage: 'before_submit', pageUrl: form.to, fields: [{ label: 'Full name', value: 'Dave' }] };
    expect((await call('PUT', `jobs/${id}/draft/capture`, { ...capture, version: 1 })).status).toBe(409);
    await call('PUT', `jobs/${id}/draft`, form);
    expect((await call('POST', `jobs/${id}/draft/approve`, { version: 1 })).body.message).toContain('filled form');

    expect((await call('PUT', `jobs/${id}/draft/capture`, { ...capture, version: 1, fields: [{ label: 'Card number', value: '1' }] })).status).toBe(400);
    expect((await call('PUT', `jobs/${id}/draft/capture`, { ...capture, version: 1, stage: 'after_submit' })).status).toBe(409);
    const attached = jobSchema.parse((await call('PUT', `jobs/${id}/draft/capture`, { ...capture, version: 1 })).body.data);
    expect(attached.draft?.captures).toMatchObject([{ stage: 'before_submit', fields: capture.fields, hasScreenshot: false }]);

    expect((await call('PUT', `jobs/${id}/draft`, form)).body.data.draft).toMatchObject({ version: 2, captures: [] });
    expect((await call('PUT', `jobs/${id}/draft/capture`, { ...capture, version: 1 })).body.message).toContain('now version 2');
    await call('PUT', `jobs/${id}/draft/capture`, { ...capture, version: 2 });
    expect((await call('POST', `jobs/${id}/draft/approve`, { version: 2 })).status).toBe(200);
    expect((await call('PUT', `jobs/${id}/draft/capture`, { ...capture, version: 3, stage: 'after_submit' })).body.data.draft.captures).toHaveLength(2);
  });
});

describe('websites', () => {
  it('is swept every 24 hours, or 12, and never more often', async () => {
    const site = jobSiteSchema.parse(await addSite());
    expect(site).toMatchObject({ name: 'jobs.example.com', createdBy: 'owner', sweep: { state: 'never', everyHours: 24 } });
    expect((await call('PATCH', `sources/${site.id}`, { sweepEveryHours: 12 })).body.data.sweep.everyHours).toBe(12);
    for (const hours of [1, 3, 6, 48]) {
      expect((await call('PATCH', `sources/${site.id}`, { sweepEveryHours: hours })).body).toMatchObject({ code: 'VALIDATION_ERROR', message: expect.stringContaining('12 or 24') });
    }
    expect((await call('GET', `sources/${site.id}`)).body.data.sweep.everyHours).toBe(12);
  });

  it('refuses the same site twice, and anything that is not a web address', async () => {
    await addSite();
    expect((await call('POST', 'sources', { url: 'https://www.jobs.example.com/' })).status).toBe(409);
    expect((await call('POST', 'sources', { url: 'javascript:alert(1)' })).status).toBe(400);
    expect((await call('POST', 'sources', { url: `https://a.example.com/${'é'.repeat(1000)}` })).status).toBe(400);
  });

  it('is due in the next daily run, even one that starts early', async () => {
    const { id } = (await call('POST', 'sources', { url: 'https://jobs.example.com' })).body.data;
    const stateAfter = async (hours: number) => {
      await test.db.websiteSource.update({ where: { id }, data: { lastCheckedAt: new Date(Date.now() - hours * 3_600_000) } });
      return (await call('GET', `sources/${id}`)).body.data.sweep.state;
    };
    expect(await stateAfter(21.9)).toBe('scheduled');
    expect(await stateAfter(22.1)).toBe('due');
    expect((await call('GET', 'sources/sweeps')).body.data).toMatchObject({ due: 1, scheduled: 0 });
  });

  it('follows a sweep, a request for one, and the counts', async () => {
    const { id } = await addSite();
    expect((await call('POST', `sources/${id}/checks`, { note: 'Found 2' })).body.data).toMatchObject({ lastCheckNote: 'Found 2', sweep: { state: 'scheduled' } });
    expect((await call('POST', `sources/${id}/sweep`)).body.data.sweep.state).toBe('due');
    await call('POST', `sources/${id}/checks`, { note: 'Login wall', needsOwner: true });
    expect(sweepSummarySchema.parse((await call('GET', 'sources/sweeps')).body.data)).toMatchObject({ total: 1, needs_you: 1, attention: 1 });
  });

  it('keeps its jobs when it is removed', async () => {
    const site = await addSite();
    const job = await addJob(1, { sourceId: site.id });
    expect((await call('DELETE', `sources/${site.id}`)).status).toBe(204);
    expect((await call('GET', `jobs/${job.id}`)).body.data.sourceId).toBeNull();
  });
});

describe('instructions', () => {
  it('a site’s send setting wins over all websites, which wins over general', async () => {
    const site = await addSite();
    const { id } = await addJob(1, { sourceId: site.id });
    const policy = async () => (await call('GET', `jobs/${id}`)).body.data.effectiveSendPolicy;
    await call('PUT', 'instructions/general', { instructions: 'Remote only', sendPolicy: 'send' });
    expect(await policy()).toBe('send');
    await call('PUT', 'instructions/web', { instructions: null, sendPolicy: 'draft' });
    expect(await policy()).toBe('draft');
    await call('PATCH', `sources/${site.id}`, { sendPolicy: 'send', instructions: 'Senior roles' });
    expect(await policy()).toBe('send');

    // Saving the text alone keeps the send setting.
    await call('PUT', 'instructions/general', { instructions: 'Remote or Lagos' });
    const { data } = (await call('GET', 'instructions')).body;
    expect(data.general).toMatchObject({ instructions: 'Remote or Lagos', sendPolicy: 'send' });
    expect(data.platforms).toHaveLength(4);
    expect(data.sources).toMatchObject([{ id: site.id, instructions: 'Senior roles', effectiveSendPolicy: 'send' }]);
    expect((await call('PUT', 'instructions/whatsapp', { instructions: 'x' })).status).toBe(400);
  });
});

it('says so when the free database plan is used up, and hides any other failure', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const failing = (message: string) => ({ user: { findUnique: () => Promise.resolve({ id: dave }) }, websiteInstruction: { findMany: () => Promise.reject(new Error('x', { cause: new Error(message) })) }, websiteSource: { findMany: () => Promise.resolve([]) } });
  try {
    now.db = failing('ERROR: 53000: compute time quota exceeded');
    expect(await call('GET', 'instructions')).toMatchObject({ status: 503, body: { code: 'FREE_PLAN_LIMIT' } });
    now.db = failing('password=secret');
    const other = await call('GET', 'instructions');
    expect(other.status).toBe(500);
    expect(JSON.stringify(other.body)).not.toContain('secret');
  } finally {
    now.db = test.db;
    vi.restoreAllMocks();
  }
});
