import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { createApp } from '../../src/app.js';
import { GatewayEvents } from '../../src/lib/events.js';
import { createJobBodySchema, saveDraftBodySchema } from '../../src/schemas/api.schema.js';
import { syncPushSchema, type SyncAction, type SyncExport, type SyncJob, type SyncSite } from '../../src/schemas/sync.schema.js';
import { CaptureService } from '../../src/services/capture.service.js';
import { DraftService } from '../../src/services/draft.service.js';
import { InstructionsService } from '../../src/services/instructions.service.js';
import { JobQueryService } from '../../src/services/job-query.service.js';
import { SourceService } from '../../src/services/source.service.js';
import { WebsiteSyncService } from '../../src/services/website-sync.service.js';
import { silentLogger } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const OWNER_KEY = 'owner-key-0123456789-0123456789-0123456789';
const AGENT_KEY = 'agent-key-0123456789-0123456789-0123456789';
const KEY = `jgs_${'a'.repeat(86)}`;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const TEXT = 'I built the payments service at my last job and would like to do the same for your team. Can we talk this week?';

type Push = z.output<typeof syncPushSchema>;

let db: TestDb;
let now: number;
let events: GatewayEvents;
let jobs: JobQueryService;
let drafts: DraftService;
let captures: CaptureService;
let sources: SourceService;
let sync: WebsiteSyncService;
/** The website as the gateway sees it. */
let site: {
  changes: { id: string; at: string; by: string; action: unknown }[];
  firstSyncDone: boolean;
  pages: SyncExport[];
  flag: number;
  pushes: Push[];
  asked: string[];
  /** What to answer instead, for the next calls to this path. */
  fail: ((path: string, method: string) => Response | Error | undefined) | undefined;
  holds: number | undefined;
};

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

function answer(path: string, method: string, body: unknown): Response | Error {
  const failed = site.fail?.(path, method);
  if (failed) return failed;
  if (path === '/flag') return json(200, { data: { flag: site.flag } });
  if (path.startsWith('/export')) {
    const at = Number(new URLSearchParams(path.split('?')[1]).get('cursor') ?? '0');
    const page = site.pages[at] ?? { sites: [], instructions: [], jobs: [], nextCursor: null };
    return json(200, { data: { ...page, nextCursor: at + 1 < site.pages.length ? String(at + 1) : null } });
  }
  if (method === 'GET') return json(200, { data: { changes: site.changes, firstSyncDone: site.firstSyncDone } });
  const push = syncPushSchema.parse(body);
  site.pushes.push(push);
  const handled = new Set(push.handled.map((item) => item.id));
  site.changes = site.changes.filter((change) => !handled.has(change.id));
  if (push.last) site.firstSyncDone = true;
  return json(200, { data: { sites: 0, jobs: site.holds ?? sentJobs().length, syncedAt: null } });
}

const sentJobs = (): SyncJob[] => site.pushes.flatMap((push) => push.jobs);
const sentUrls = () => sentJobs().map((job) => job.url);
const everythingSent = () => JSON.stringify(site.pushes);
const owner = (action: SyncAction | Record<string, unknown>, at = new Date(now), by = 'owner') => site.changes.push({ id: `c${String(site.changes.length + 1)}`, at: at.toISOString(), by, action });

beforeEach(() => {
  db = createTestDb();
  now = Date.now();
  site = { changes: [], firstSyncDone: true, pages: [], flag: 1, pushes: [], asked: [], fail: undefined, holds: undefined };
  events = new GatewayEvents();
  jobs = new JobQueryService(db.prisma, events);
  captures = new CaptureService(db.prisma, jobs, join(tmpdir(), 'job-gateway-sync-forms'), silentLogger);
  drafts = new DraftService(db.prisma, jobs, events, captures);
  sources = new SourceService(db.prisma, events);
  sync = new WebsiteSyncService(db.prisma, { jobs, drafts, captures, sources, instructions: new InstructionsService(db.prisma) }, silentLogger, {
    websiteUrl: 'https://app.example.com',
    encryptionKey: Buffer.alloc(32, 7),
    now: () => now,
    fetch: (input, init) => {
      const url = input instanceof Request ? input.url : input.toString();
      expect(url.startsWith('https://app.example.com/api/sync')).toBe(true);
      expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${KEY}`);
      const path = url.slice('https://app.example.com/api/sync'.length);
      site.asked.push(`${init?.method ?? 'GET'} ${path}`);
      const result = answer(path, init?.method ?? 'GET', typeof init?.body === 'string' ? JSON.parse(init.body) : undefined);
      return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
    },
  });
});
afterEach(async () => {
  await db.cleanup();
});

/** Switched on and synced once, with what was sent then forgotten. */
async function on(): Promise<void> {
  await sync.start(KEY);
  await sync.sync();
  expect(await sync.state()).toMatchObject({ state: 'on', problem: null });
  site.pushes = [];
  site.asked = [];
}

const addSite = (url = 'https://jobs.example.com') => sources.create({ url }, 'owner');
let count = 0;
async function addJob(sourceId: string, fields: Record<string, unknown> = {}) {
  count += 1;
  const { job } = await jobs.create(
    createJobBodySchema.parse({
      url: `https://jobs.example.com/role-${String(count)}`,
      title: `Role ${String(count)}`,
      description: `Listing ${String(count)}: ${['alpha', 'bravo', 'charlie', 'delta', 'echo'].map((word) => word + String(count)).join(' ')}`,
      sourceId,
      ...fields,
    }),
    'agent',
  );
  return db.prisma.jobPost.findUniqueOrThrow({ where: { id: job.id }, select: { id: true, url: true } }).then(({ id, url }) => ({ id, url: url ?? '' }));
}
const saveDraft = (id: string, fields: Record<string, unknown> = {}) => drafts.save(id, saveDraftBodySchema.parse({ channel: 'email', to: 'hr@example.com', text: TEXT, ...fields }));
const rowOf = (url: string) => db.prisma.jobPost.findUniqueOrThrow({ where: { url } });
const rowOfSite = (id: string) => db.prisma.source.findUniqueOrThrow({ where: { id } });

describe('what the agent did on the website while this computer was off', () => {
  const url = 'https://jobs.example.com/away';
  const agent = (action: SyncAction | Record<string, unknown>, at = new Date(now)) => {
    owner(action, at, 'agent');
  };
  const report = (more: Record<string, unknown> = {}) => ({ kind: 'job.report', url, siteUrl: 'https://jobs.example.com', body: { title: 'Engineer', description: 'A listing long enough to be kept.', ...more } });
  const save = { kind: 'draft.save', url, body: { channel: 'email', to: 'hr@example.com', text: TEXT } };
  const refusals = () => site.pushes.flatMap((push) => push.handled).map((item) => item.refused);
  /** What the watcher would wake the agent here for. */
  const woken = () => {
    const heard: string[] = [];
    events.on('draft.approved', () => heard.push('approved'));
    return heard;
  };

  it('is taken in whole, as website jobs of this computer, and goes back to the copy', async () => {
    const { id: sourceId } = await addSite();
    await on();
    agent(report({ postedAt: '2026-12-10T08:00:00.000Z' }));
    agent(save);
    agent({ kind: 'draft.form', url, body: { version: 1, stage: 'before_submit', pageUrl: url, fields: [{ label: 'Name', value: 'Ada' }] } });
    agent({ kind: 'job.update', url, body: { status: 'shortlisted' } });
    agent({ kind: 'site.add', url: 'https://new.example.com', body: { url: 'https://new.example.com' } });
    agent({ kind: 'site.check', url: 'https://jobs.example.com', body: { note: 'One job' } }, new Date(now - HOUR));
    agent({ kind: 'site.check', url: 'https://gone.example.com', body: { note: 'None' } });
    await sync.sync();
    expect(refusals()).toEqual(Array(7).fill(null));
    expect(await rowOf(url)).toMatchObject({ origin: 'website', sourceId, createdBy: 'agent', status: 'shortlisted', draftStatus: 'pending', draftVersion: 1, postedAt: new Date('2026-12-10T08:00:00.000Z') });
    expect(await rowOfSite(sourceId)).toMatchObject({ lastCheckNote: 'One job', lastCheckedAt: new Date(now - HOUR) });
    expect(await db.prisma.source.findUniqueOrThrow({ where: { url: 'https://new.example.com' } })).toMatchObject({ createdBy: 'agent' });
    expect(sentJobs()).toMatchObject([{ url, captures: [{ stage: 'before_submit' }] }]);
  });

  it('a job this computer knows already stays one, and one already applied to counts as that', async () => {
    const { id: sourceId } = await addSite();
    const job = await addJob(sourceId, { url });
    await on();
    agent(report({ status: 'applied', note: 'Applied on the site' }));
    agent(report());
    await sync.sync();
    expect(await db.prisma.jobPost.count()).toBe(1);
    expect(await rowOf(url)).toMatchObject({ id: job.id, status: 'applied', note: 'Applied on the site' });
  });

  it('a job known here from a chat stays private and as it is', async () => {
    const { id: sourceId } = await addSite();
    const job = await addJob(sourceId, { url, title: 'SECRET role' });
    await db.prisma.jobPost.update({ where: { id: job.id }, data: { origin: 'chat' } });
    await on();
    agent(report({ status: 'applied' }));
    await sync.sync();
    expect(await rowOf(url)).toMatchObject({ origin: 'chat', status: 'new' });
    expect(everythingSent()).not.toContain('SECRET');
  });

  it('a job with no website named still counts as one from a website', async () => {
    await on();
    agent({ ...report(), siteUrl: null });
    await sync.sync();
    expect(sentUrls()).toEqual([url]);
  });

  it('an approved application it sent already is not given to the agent here to send again', async () => {
    const heard = woken();
    await on();
    agent(report());
    agent(save);
    owner({ kind: 'draft.approve', url, body: { version: 1 } });
    agent({ kind: 'draft.sent', url, body: { version: 2 } });
    await sync.sync();
    expect(refusals()).toEqual([null, null, null, null]);
    expect(await rowOf(url)).toMatchObject({ draftStatus: 'sent', draftVersion: 3 });
    expect(heard).toEqual([]);
  });

  it('an approval it did not get to does wake the agent here', async () => {
    const heard = woken();
    await on();
    agent(report());
    agent(save);
    owner({ kind: 'draft.approve', url, body: { version: 1 } });
    await sync.sync();
    expect(heard).toEqual(['approved']);
  });

  it('what it sent counts as sent, also when the draft here was approved anew since', async () => {
    const { id: sourceId } = await addSite();
    const job = await addJob(sourceId, { url });
    await saveDraft(job.id);
    await saveDraft(job.id);
    await drafts.approve(job.id, { version: 2 });
    await on();
    agent({ kind: 'draft.sent', url, body: { version: 2 } });
    agent({ kind: 'draft.sent', url, body: { version: 2 } });
    await sync.sync();
    expect(refusals()).toEqual([null, null]);
    expect((await rowOf(url)).draftStatus).toBe('sent');
  });

  it('a draft written here later stands', async () => {
    const { id: sourceId } = await addSite();
    const job = await addJob(sourceId, { url });
    await saveDraft(job.id, { text: `${TEXT} From here.` });
    await on();
    agent(save, new Date(now - HOUR));
    await sync.sync();
    expect(refusals()).toEqual(['The draft was changed on your computer after that, so the newer one stands.']);
    expect((await rowOf(url)).draftText).toContain('From here.');
  });

  it('asks for the rest at once when there is more, and again in a few minutes for what was kept back', async () => {
    await on();
    const parts = [{ changes: [{ id: 'a', at: new Date(now).toISOString(), by: 'agent', action: report() }], firstSyncDone: true, more: true }, { changes: [], firstSyncDone: true, held: true }];
    site.fail = (path, method) => (path === '' && method === 'GET' && parts.length > 0 ? json(200, { data: parts.shift() }) : undefined);
    await sync.sync();
    expect([parts.length, site.pushes.length]).toEqual([0, 2]);
    now += 4 * MINUTE;
    site.pushes = [];
    await sync.tick();
    expect(site.pushes).toHaveLength(1);
    now += 4 * MINUTE;
    await sync.tick();
    expect(site.pushes).toHaveLength(1);
  });
});

describe('what never leaves the computer', () => {
  async function message(id: string, text: string) {
    const chat = await db.prisma.chat.create({ data: { jid: '934ac5b5@g.us', type: 'group', name: 'SECRET group', monitored: true, role: 'job_source', instructions: 'SECRET chat rule' } });
    await db.prisma.message.create({ data: { id, chatId: chat.id, waMessageId: id, fromMe: false, type: 'text', text, sentAt: new Date(), origin: 'live' } });
  }

  it('a job posted in a chat, and one picked out of a chat message with its own address', async () => {
    await message('m1', 'SECRET post');
    await jobs.create(createJobBodySchema.parse({ messageId: 'm1', title: 'SECRET role' }), 'agent');
    await addJob('', { sourceId: undefined, fromMessageId: 'm1', url: 'https://secret.example.com/lead', description: 'SECRET lead from a digest line' });
    await on();
    expect(await db.prisma.jobPost.count()).toBe(2);
    await sync.sync();
    expect(everythingSent()).not.toContain('SECRET');
  });

  it.each(['chat', 'email', 'unknown'])('a job recorded as %s, whatever else it looks like', async (origin) => {
    const { id: sourceId } = await addSite();
    const job = await addJob(sourceId, { title: 'SECRET role' });
    await saveDraft(job.id, { text: `SECRET ${TEXT}` });
    await db.prisma.jobPost.update({ where: { id: job.id }, data: { origin } });
    await sync.start(KEY);
    await sync.sync();
    owner({ kind: 'job.update', url: job.url, body: { note: 'x' } });
    await sync.sync();
    expect(sentJobs()).toEqual([]);
    expect(everythingSent()).not.toContain('SECRET');
    // The owner's change is refused as for a job that is not there, and nothing here changed.
    expect(site.pushes.flatMap((push) => push.handled)).toEqual([{ id: 'c1', refused: 'This job is not among the website jobs on your computer.' }]);
    expect((await rowOf(job.url)).note).toBeNull();
  });

  it('that a website job repeats a private one', async () => {
    const { id: sourceId } = await addSite();
    const [first, second] = [await addJob(sourceId), await addJob(sourceId)];
    await db.prisma.jobPost.update({ where: { id: first.id }, data: { origin: 'chat' } });
    await db.prisma.jobPost.update({ where: { id: second.id }, data: { duplicateOfId: first.id, status: 'duplicate' } });
    await sync.start(KEY);
    await sync.sync();
    expect(sentJobs()).toMatchObject([{ url: second.url, duplicateOfUrl: null }]);
  });

  it('instructions for chats, inboxes and the other apps', async () => {
    const instructions = new InstructionsService(db.prisma);
    for (const target of ['whatsapp', 'telegram', 'email'] as const) await instructions.setPlatform(target, `SECRET ${target}`);
    await instructions.setPlatform('general', 'Remote only');
    await instructions.setPlatform('web', 'Skip agencies', 'draft');
    await db.prisma.emailAccount.create({ data: { address: 'SECRET@example.com', password: 'SECRET', senders: 'x@example.com', instructions: 'SECRET inbox' } });
    await sync.start(KEY);
    await sync.sync();
    expect(everythingSent()).not.toContain('SECRET');
    expect(site.pushes[0]?.base?.instructions.map((row) => [row.target, row.instructions, row.sendPolicy])).toEqual([['general', 'Remote only', null], ['web', 'Skip agencies', 'draft']]);
  });

  it('but a website job does, also once its website is removed', async () => {
    const { id: sourceId } = await addSite();
    const job = await addJob(sourceId);
    await sources.remove(sourceId);
    await sync.start(KEY);
    await sync.sync();
    expect(sentJobs()).toMatchObject([{ url: job.url, siteUrl: null }]);
  });
});

describe('the first sync', () => {
  const time = (hoursAgo: number) => new Date(Date.now() - hoursAgo * HOUR).toISOString();
  const theirSite = (more: Partial<SyncSite> = {}): SyncSite => ({
    url: 'https://jobs.example.com', name: 'Theirs', searchFor: 'backend', instructions: null, sendPolicy: null, enabled: true, createdBy: 'owner', lastCheckedAt: null,
    lastCheckNote: null, sweepEveryHours: 24, sweepRequestedAt: null, needsOwner: false, createdAt: time(48), updatedAt: time(48), ...more,
  });
  const draft: SyncJob['draft'] = { channel: 'form', to: 'https://a.example.com/apply', subject: null, text: 'Theirs', status: 'pending', note: null, checks: [], version: 3, updatedAt: time(5), approvedAt: null, sentAt: null };
  const theirJob = (url: string, more: Partial<SyncJob> = {}): SyncJob => ({
    url, siteUrl: 'https://jobs.example.com', createdBy: 'agent', kind: 'job', contact: null, text: 'A listing', postedAt: null, status: 'new', statusChangedAt: null, note: null,
    extracted: { role: 'Engineer' }, dedupeKey: url.slice(-20), duplicateOfUrl: null, createdAt: time(10), draft: null, captures: [], ...more,
  });
  const page = (more: Partial<SyncExport>): SyncExport => ({ sites: [], instructions: [], jobs: [], nextCursor: null, ...more });

  beforeEach(() => {
    site.firstSyncDone = false;
  });

  it('brings over what the account had, page by page, and sends everything back', async () => {
    const repost = theirJob('https://a.example.com/2', { status: 'duplicate', duplicateOfUrl: 'https://a.example.com/1' });
    const captures: SyncJob['captures'] = [{ stage: 'before_submit', draftVersion: 3, pageUrl: 'https://a.example.com/apply', fields: [{ label: 'Name', value: 'Ada' }] }];
    site.pages = [
      page({ sites: [theirSite()], instructions: [{ target: 'general', instructions: 'Remote only', sendPolicy: null, updatedAt: time(2) }], jobs: [repost] }),
      page({ jobs: [theirJob('https://a.example.com/1', { draft, captures })] }),
    ];
    await sync.start(KEY);
    await sync.sync();

    const original = await rowOf('https://a.example.com/1');
    expect(original).toMatchObject({ origin: 'website', status: 'new', draftVersion: 3, draftStatus: 'pending', draftText: 'Theirs' });
    expect(original.sourceId).not.toBeNull();
    expect(await db.prisma.applicationCapture.count({ where: { jobId: original.id } })).toBe(1);
    expect(await rowOf('https://a.example.com/2')).toMatchObject({ status: 'duplicate', duplicateOfId: original.id });
    expect((await new InstructionsService(db.prisma).get()).general.instructions).toBe('Remote only');
    expect(sentUrls().sort()).toEqual(['https://a.example.com/1', 'https://a.example.com/2']);
    expect(sentJobs().find((job) => job.url.endsWith('1'))).toMatchObject({ draft, captures });
    expect(site.pushes.map((push) => push.last)).toEqual([false, true]);
    expect((await sync.state()).state).toBe('on');
  });

  it('makes one record of the same address: the later decision, this computer’s draft', async () => {
    const { id: sourceId } = await addSite();
    const [decidedThere, decidedHere, privateHere] = [await addJob(sourceId), await addJob(sourceId), await addJob(sourceId)];
    await saveDraft(decidedThere.id);
    await jobs.update(decidedHere.id, { status: 'applied', note: 'Here' }, 'owner');
    await db.prisma.jobPost.update({ where: { id: privateHere.id }, data: { origin: 'chat' } });
    site.pages = [
      page({
        jobs: [
          theirJob(decidedThere.url, { status: 'shortlisted', statusChangedAt: time(1), draft, note: 'There' }),
          theirJob(decidedHere.url, { status: 'skipped', statusChangedAt: time(1), note: 'There' }),
          theirJob(privateHere.url, { status: 'skipped', statusChangedAt: time(1) }),
        ],
      }),
    ];
    await sync.start(KEY);
    await sync.sync();
    expect(await db.prisma.jobPost.count()).toBe(3);
    expect(await rowOf(decidedThere.url)).toMatchObject({ status: 'shortlisted', draftText: TEXT, draftVersion: 1, note: 'There' });
    expect(await rowOf(decidedHere.url)).toMatchObject({ status: 'applied', note: 'Here' });
    expect(await rowOf(privateHere.url)).toMatchObject({ status: 'new', origin: 'chat' });
    expect(sentUrls()).not.toContain(privateHere.url);
  });

  it('brings over how an application went and its steps', async () => {
    const time = new Date(now - 9 * HOUR).toISOString();
    const step = (type: 'found' | 'status' | 'outcome', to: string) => ({ type, from: null, to, by: 'owner' as const, at: time, backfilled: false, fromEmail: false });
    site.firstSyncDone = false;
    site.pages = [{ sites: [], instructions: [], nextCursor: null, jobs: [{
      url: 'https://jobs.example.com/there', siteUrl: null, createdBy: 'owner', kind: 'job', contact: null, text: 'A listing', postedAt: null, status: 'applied', statusChangedAt: time, note: null,
      extracted: null, dedupeKey: 'there', duplicateOfUrl: null, createdAt: time, outcome: 'offer', outcomeAt: time, history: [step('found', 'new'), step('status', 'applied'), step('outcome', 'offer')], draft: null, captures: [],
    }] }];
    await sync.start(KEY);
    await sync.sync();
    const row = await rowOf('https://jobs.example.com/there');
    expect(row).toMatchObject({ outcome: 'offer', outcomeAt: new Date(time) });
    expect(await db.prisma.jobEvent.findMany({ where: { jobId: row.id }, orderBy: { id: 'asc' } })).toMatchObject([{ type: 'found' }, { type: 'status', by: 'owner' }, { type: 'outcome', to: 'offer', by: 'owner' }]);
  });

  it('keeps the later instructions, and never clears some with none', async () => {
    const instructions = new InstructionsService(db.prisma);
    await instructions.setPlatform('general', 'Older, here');
    await instructions.setPlatform('web', 'Only here');
    const later = new Date(now + HOUR).toISOString();
    site.pages = [page({ instructions: [{ target: 'general', instructions: 'Newer, there', sendPolicy: null, updatedAt: later }, { target: 'web', instructions: null, sendPolicy: 'send', updatedAt: later }] })];
    await sync.start(KEY);
    await sync.sync();
    const { general, platforms } = await instructions.get();
    expect(general.instructions).toBe('Newer, there');
    expect(platforms.find((row) => row.platform === 'web')).toMatchObject({ instructions: 'Only here', sendPolicy: 'send' });
  });

  it('does not bring over sending without asking, for everything', async () => {
    site.pages = [page({ instructions: [{ target: 'general', instructions: 'Remote only', sendPolicy: 'send', updatedAt: time(1) }] })];
    await sync.start(KEY);
    await sync.sync();
    expect((await new InstructionsService(db.prisma).get()).general).toMatchObject({ instructions: 'Remote only', sendPolicy: null });
  });

  it('does not take over while jobs are missing there, and merging again after a failure doubles nothing', async () => {
    site.pages = [page({ sites: [theirSite()], jobs: [theirJob('https://a.example.com/1', { draft })] })];
    site.holds = 0;
    await sync.start(KEY);
    await sync.sync();
    expect(site.pushes.some((push) => push.last)).toBe(false);
    expect(await sync.state()).toMatchObject({ state: 'starting', problem: 'The website holds 0 of 1 jobs after the first sync.' });

    site.holds = undefined;
    now += 6 * MINUTE;
    await sync.tick();
    expect(await sync.state()).toMatchObject({ state: 'on', problem: null });
    expect([await db.prisma.jobPost.count(), await db.prisma.source.count()]).toEqual([1, 1]);
  });
});

describe('what the owner did on the copy', () => {
  it('an approval is done here, wakes the agent, and goes back as done', async () => {
    const job = await addJob((await addSite()).id);
    await saveDraft(job.id);
    await on();
    const approved: unknown[] = [];
    events.on('draft.approved', (event) => approved.push(event));
    owner({ kind: 'draft.approve', url: job.url, body: { version: 1, text: `${TEXT} Thank you.` } });
    await sync.sync();
    expect(await rowOf(job.url)).toMatchObject({ draftStatus: 'approved', draftVersion: 2, draftText: `${TEXT} Thank you.` });
    expect(approved).toEqual([expect.objectContaining({ jobId: job.id, draftVersion: 2 })]);
    expect(site.pushes).toMatchObject([{ handled: [{ id: 'c1', refused: null }], jobs: [{ url: job.url, draft: { status: 'approved', version: 2 } }], last: true }]);
  });

  it('an approval of an old version is refused, and the copy gets the draft as it is', async () => {
    const job = await addJob((await addSite()).id);
    await saveDraft(job.id);
    await on();
    owner({ kind: 'draft.approve', url: job.url, body: { version: 1 } });
    await saveDraft(job.id, { text: `${TEXT} New words.` });
    await sync.sync();
    expect(await rowOf(job.url)).toMatchObject({ draftStatus: 'pending', draftVersion: 2 });
    expect(site.pushes[0]?.handled[0]?.refused).toContain('The draft changed since you saw it (now version 2)');
    expect(sentJobs()).toMatchObject([{ draft: { status: 'pending', version: 2 } }]);
  });

  it('a refused change undoes itself on the copy although nothing changed here', async () => {
    const job = await addJob((await addSite()).id);
    await saveDraft(job.id, { channel: 'form', to: 'https://jobs.example.com/apply' });
    await db.prisma.jobPost.update({ where: { id: job.id }, data: { updatedAt: new Date(now - HOUR) } });
    await on();
    owner({ kind: 'draft.approve', url: job.url, body: { version: 1 } });
    await sync.sync();
    expect(site.pushes[0]?.handled[0]?.refused).toContain('has not attached the filled form yet');
    expect(sentUrls()).toEqual([job.url]);
  });

  it('the later decision wins, and what else was sent with it still counts', async () => {
    const { id: sourceId } = await addSite();
    const [here, there] = [await addJob(sourceId), await addJob(sourceId)];
    await on();
    await jobs.update(here.id, { status: 'applied' }, 'owner');
    owner({ kind: 'job.update', url: here.url, body: { status: 'skipped', note: 'From the phone' } }, new Date(now - HOUR));
    owner({ kind: 'job.update', url: there.url, body: { status: 'shortlisted' } });
    await sync.sync();
    expect(await rowOf(here.url)).toMatchObject({ status: 'applied', note: 'From the phone' });
    expect(await rowOf(there.url)).toMatchObject({ status: 'shortlisted' });
  });

  it('a decision keeps the time it was made on the phone, so a later one in the same sync counts too', async () => {
    const { id: sourceId } = await addSite();
    const job = await addJob(sourceId);
    await on();
    owner({ kind: 'job.update', url: job.url, body: { status: 'shortlisted' } }, new Date(now - 3 * HOUR));
    owner({ kind: 'job.update', url: job.url, body: { status: 'applied' } }, new Date(now - 2 * HOUR), 'agent');
    await sync.sync();
    expect(await rowOf(job.url)).toMatchObject({ status: 'applied', statusChangedAt: new Date(now - 2 * HOUR) });
    const steps = await db.prisma.jobEvent.findMany({ where: { jobId: job.id, type: 'status' }, orderBy: { at: 'asc' } });
    expect(steps).toMatchObject([
      { from: 'new', to: 'shortlisted', by: 'owner', at: new Date(now - 3 * HOUR), backfilled: false },
      { from: 'shortlisted', to: 'applied', by: 'agent', at: new Date(now - 2 * HOUR), backfilled: false },
    ]);
  });

  it('an answer given on the phone is recorded here with its day, and one from an email leaves without the email', async () => {
    const { id: sourceId } = await addSite();
    const [phone, mail] = [await addJob(sourceId), await addJob(sourceId)];
    for (const { id } of [phone, mail]) await jobs.update(id, { status: 'applied' }, 'agent');
    await on();
    now = Date.now();
    const heard = new Date(now);
    owner({ kind: 'job.outcome', url: phone.url, body: { outcome: 'interview', at: heard.toISOString() } });
    const reply = await db.prisma.emailReply.create({ data: { fingerprint: 'f1', fromName: 'SECRET sender', subject: 'SECRET subject', receivedAt: heard, candidates: [], jobId: mail.id } });
    await jobs.recordReply(mail.id, { outcome: 'offer', at: heard, replyId: reply.id }, 'agent');
    await sync.sync();
    expect(site.pushes.flatMap((push) => push.handled).map((item) => item.refused)).toEqual([null]);
    expect(await rowOf(phone.url)).toMatchObject({ outcome: 'interview', outcomeAt: heard });
    const sent = Object.fromEntries(sentJobs().map((job) => [job.url, job]));
    expect(sent[phone.url]).toMatchObject({ outcome: 'interview', history: [{ type: 'found' }, { type: 'status' }, { type: 'outcome', by: 'owner', fromEmail: false }] });
    expect(sent[mail.url]?.history?.at(-1)).toMatchObject({ to: 'offer', by: 'agent', fromEmail: true });
    expect(everythingSent()).not.toContain('SECRET');
  });

  it('websites are added, changed, swept and removed, and their jobs stay', async () => {
    const old = await addSite('https://old.example.com');
    const job = await addJob(old.id);
    const swept = await addSite('https://swept.example.com');
    await on();
    owner({ kind: 'site.add', url: 'https://new.example.com', body: { url: 'https://new.example.com', searchFor: 'Remote' } });
    owner({ kind: 'site.update', url: 'https://new.example.com', body: { sweepEveryHours: 3, instructions: 'Skip agencies' } });
    owner({ kind: 'site.sweep', url: swept.url });
    owner({ kind: 'site.remove', url: old.url });
    owner({ kind: 'site.update', url: old.url, body: { enabled: false } });
    await sync.sync();
    expect(await db.prisma.source.findUnique({ where: { url: 'https://new.example.com' } })).toMatchObject({ searchFor: 'Remote', sweepEveryHours: 3, instructions: 'Skip agencies', createdBy: 'owner' });
    expect((await rowOfSite(swept.id)).sweepRequestedAt).not.toBeNull();
    expect(await rowOf(job.url)).toMatchObject({ sourceId: null });
    expect(site.pushes[0]?.base?.sites.map((item) => item.url).sort()).toEqual(['https://new.example.com', 'https://swept.example.com']);
    expect(site.pushes[0]?.handled.map((item) => item.refused)).toEqual([null, null, null, null, 'This website was removed on your computer.']);
  });

  it('instructions changed here since then stand', async () => {
    await on();
    owner({ kind: 'instructions', target: 'general', body: { instructions: 'Phone' } });
    owner({ kind: 'instructions', target: 'web', body: { instructions: 'Old phone' } }, new Date(now - HOUR));
    const instructions = new InstructionsService(db.prisma);
    await instructions.setPlatform('web', 'Here');
    await sync.sync();
    const { general, platforms } = await instructions.get();
    expect([general.instructions, platforms.find((row) => row.platform === 'web')?.instructions]).toEqual(['Phone', 'Here']);
  });

  it('cannot let the agent send in chats and email, but keeps the words that came with it', async () => {
    await on();
    owner({ kind: 'instructions', target: 'general', body: { instructions: 'Remote only', sendPolicy: 'send' } });
    owner({ kind: 'instructions', target: 'web', body: { instructions: null, sendPolicy: 'send' } });
    await sync.sync();
    const { general, platforms } = await new InstructionsService(db.prisma).get();
    expect(general).toMatchObject({ instructions: 'Remote only', effectiveSendPolicy: 'draft' });
    expect(platforms.map((row) => [row.platform, row.effectiveSendPolicy])).toEqual([['whatsapp', 'draft'], ['telegram', 'draft'], ['web', 'send'], ['email', 'draft']]);
    expect(site.pushes[0]?.handled.map((item) => item.refused)).toEqual([expect.stringContaining('only be turned on at your computer'), null]);
  });

  it('a change this version does not know is refused and holds up nothing', async () => {
    const job = await addJob((await addSite()).id);
    await on();
    owner({ kind: 'job.teleport', url: job.url });
    owner({ kind: 'job.update', url: job.url, body: { status: 'shortlisted' } });
    await sync.sync();
    expect(site.pushes[0]?.handled).toEqual([{ id: 'c1', refused: expect.stringContaining('Update the app') as string }, { id: 'c2', refused: null }]);
    expect(await rowOf(job.url)).toMatchObject({ status: 'shortlisted' });
  });

  it('is done once, also when telling the website about it fails', async () => {
    const job = await addJob((await addSite()).id);
    await saveDraft(job.id);
    await on();
    owner({ kind: 'draft.approve', url: job.url, body: { version: 1 } });
    site.fail = (_path, method) => (method === 'POST' ? new Error('no connection') : undefined);
    await sync.sync();
    expect(await sync.state()).toMatchObject({ state: 'on', problem: 'no connection' });
    site.fail = undefined;
    await sync.sync();
    expect(site.pushes[0]?.handled).toEqual([{ id: 'c1', refused: null }]);
    expect(await rowOf(job.url)).toMatchObject({ draftStatus: 'approved', draftVersion: 2 });
  });
});

describe('when it syncs', () => {
  const syncs = () => site.asked.filter((call) => call === 'GET ').length;
  const asks = () => site.asked.filter((call) => call === 'GET /flag').length;

  it('sends only what changed, a newly attached form included', async () => {
    const { id: sourceId } = await addSite();
    const [quiet, formed] = [await addJob(sourceId), await addJob(sourceId)];
    await saveDraft(formed.id, { channel: 'form', to: 'https://jobs.example.com/apply' });
    await db.prisma.jobPost.updateMany({ data: { updatedAt: new Date(now - HOUR) } });
    await on();
    await new CaptureService(db.prisma, jobs, join(tmpdir(), 'wag-unused'), silentLogger).attach(formed.id, { version: 1, stage: 'before_submit', pageUrl: 'https://jobs.example.com/apply', fields: [{ label: 'Name', value: 'Ada' }] });
    await sync.sync();
    expect(sentUrls()).toEqual([formed.url]);
    expect(sentUrls()).not.toContain(quiet.url);
  });

  it('twice a day with nothing going on, asking only once an hour', async () => {
    await on();
    for (let minute = 0; minute < 14 * 60; minute += 1) {
      now += MINUTE;
      await sync.tick();
    }
    expect(syncs()).toBe(1);
    expect(asks()).toBeLessThanOrEqual(16);
  });

  it('every few minutes while a draft waits, and at once when the owner did something', async () => {
    const job = await addJob((await addSite()).id);
    await saveDraft(job.id);
    now += MINUTE;
    await on();
    for (let minute = 0; minute < 30; minute += 1) {
      now += MINUTE;
      await sync.tick();
    }
    expect(asks()).toBe(10);
    expect(syncs()).toBe(0);
    owner({ kind: 'draft.approve', url: job.url, body: { version: 1 } });
    site.flag = 2;
    for (let minute = 0; minute < 3; minute += 1) {
      now += MINUTE;
      await sync.tick();
    }
    expect(await rowOf(job.url)).toMatchObject({ draftStatus: 'approved' });
    expect(syncs()).toBe(1);
  });

  it('a draft saved here goes once the agent has been quiet', async () => {
    const job = await addJob((await addSite()).id);
    await on();
    await saveDraft(job.id);
    const saved = Date.now();
    now = saved + 4 * MINUTE;
    await sync.tick();
    expect(syncs()).toBe(0);
    now = saved + 6 * MINUTE;
    await sync.tick();
    expect(sentJobs()).toMatchObject([{ url: job.url, draft: { version: 1 } }]);
  });

  it('waits longer after each failure, and stops for good when the owner stopped it on the website', async () => {
    await on();
    now += 14 * HOUR;
    site.fail = () => json(503, { message: 'Busy.', code: 'INTERNAL_ERROR' });
    for (let minute = 0; minute < 60; minute += 1) {
      now += MINUTE;
      await sync.tick();
    }
    expect(asks()).toBeLessThanOrEqual(4);
    expect(await sync.state()).toMatchObject({ state: 'on', problem: 'Busy.' });

    site.fail = () => json(410, { message: 'Stopped.', code: 'SYNC_REMOVED' });
    now += 7 * HOUR;
    await sync.tick();
    expect(await sync.state()).toMatchObject({ state: 'removed', problem: null });
    site.asked = [];
    now += 24 * HOUR;
    await sync.tick();
    expect(site.asked).toEqual([]);
  });

  it('never sends a record the website would refuse, and sends the rest', async () => {
    const { id: sourceId } = await addSite();
    const [odd, fine] = [await addJob(sourceId), await addJob(sourceId)];
    await db.prisma.jobPost.update({ where: { id: odd.id }, data: { text: 'x'.repeat(30_000) } });
    await sync.start(KEY);
    await sync.sync();
    expect(sentUrls()).toEqual([fine.url]);
  });

  it('splits many jobs into batches', async () => {
    const { id: sourceId } = await addSite();
    const listing = (n: number) => ({ origin: 'website', url: `https://jobs.example.com/many-${String(n)}`, text: 'x'.repeat(15_000), dedupeKey: String(n), sourceId, createdBy: 'agent', createdAt: new Date(now - n * MINUTE) });
    await db.prisma.jobPost.createMany({ data: Array.from({ length: 120 }, (_, n) => listing(n)) });
    await sync.start(KEY);
    await sync.sync();
    expect(site.pushes.map((push) => push.jobs.length)).toEqual([50, 50, 20]);
    expect(site.pushes.map((push) => [push.base !== undefined, push.last])).toEqual([[true, false], [false, false], [false, true]]);
    expect(sentUrls()[0]).toBe('https://jobs.example.com/many-119');
  });
});

describe('the owner’s routes', () => {
  const app = (websiteSync?: WebsiteSyncService) =>
    createApp({
      prisma: db.prisma,
      whatsapp: { status: () => 'open', logout: () => Promise.resolve() },
      apiKey: OWNER_KEY,
      agentApiKey: AGENT_KEY,
      logger: silentLogger,
      mediaDir: join(tmpdir(), 'wag-website-sync-unused'),
      events,
      ...(websiteSync ? { websiteSync } : {}),
    });
  const auth = (key: string) => `Bearer ${key}`;

  it('start and stop it, never show the key, and refuse the agent', async () => {
    const started = await request(app(sync)).put('/api/website-sync').set('Authorization', auth(OWNER_KEY)).send({ key: KEY });
    expect(started.status).toBe(200);
    await sync.sync();
    const state = await request(app(sync)).get('/api/website-sync').set('Authorization', auth(OWNER_KEY));
    expect(state.body).toMatchObject({ data: { available: true, state: 'on' } });
    expect(started.text + state.text).not.toContain(KEY);
    expect((await db.prisma.websiteSync.findUniqueOrThrow({ where: { id: 'self' } })).key).not.toContain(KEY);
    for (const method of ['get', 'put', 'delete'] as const) {
      expect((await request(app(sync))[method]('/api/website-sync').set('Authorization', auth(AGENT_KEY)).send({ key: KEY })).status).toBe(403);
    }
    expect((await request(app(sync)).delete('/api/website-sync').set('Authorization', auth(OWNER_KEY))).status).toBe(204);
    expect((await sync.state()).state).toBe('off');
  });

  it('refuse a malformed key, and say so when the gateway runs from its code', async () => {
    expect((await request(app(sync)).put('/api/website-sync').set('Authorization', auth(OWNER_KEY)).send({ key: 'nope' })).status).toBe(400);
    expect((await request(app()).put('/api/website-sync').set('Authorization', auth(OWNER_KEY)).send({ key: KEY })).status).toBe(503);
    expect((await request(app()).get('/api/website-sync').set('Authorization', auth(OWNER_KEY))).body).toMatchObject({ data: { available: false, state: 'off' } });
  });
});
