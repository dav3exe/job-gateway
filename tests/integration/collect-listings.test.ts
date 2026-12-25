import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { collectorFor, htmlToText } from '../../src/lib/collectors.js';
import { GatewayEvents } from '../../src/lib/events.js';
import type { GuardedResponse } from '../../src/lib/guarded-fetch.js';
import { CollectService, type Fetcher } from '../../src/services/collect.service.js';
import { SourceService } from '../../src/services/source.service.js';
import { silentLogger } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

/** W1-1: the gateway reads job sites' feeds itself and wakes the agent only for listings it has not seen. */

const OWNER_KEY = 'owner-key-0123456789-0123456789-0123456789';
const AGENT_KEY = 'agent-key-0123456789-0123456789-0123456789';
const AGENT = { Authorization: `Bearer ${AGENT_KEY}` };
const DAY = 86_400_000;
const TEXT = '<p>Build and run <strong>TypeScript</strong> services &amp; APIs for a remote team.</p><ul><li>3+ years</li></ul>';

/** Hand-written items in each feed's real shape (field names checked against both feeds on 18 Dec 2026). */
const remoteOk = (n: number) => ({ id: String(n), position: `Backend Engineer ${String(n)}`, company: 'Acme', location: '', description: TEXT, url: `https://remoteOK.com/remote-jobs/backend-${String(n)}`, date: '2026-12-17T16:52:19+00:00' });
const REMOTE_OK_FEED = [{ last_updated: 1, legal: 'API Terms of Service: please link back.' }, remoteOk(1), remoteOk(2), { position: 'No address', description: TEXT }];
const WORKING_NOMADS_FEED = [
  { url: 'https://www.workingnomads.com/job/go/1/', title: 'Frontend Developer', company_name: 'Beta', location: 'Anywhere', description: TEXT, pub_date: '2026-12-17T04:16:56-05:00' },
  { url: 'https://www.workingnomads.com/job/go/2/', title: 'Too short', company_name: 'Beta', description: '<p>Hi</p>' },
];

const answer = (status: number, body: unknown): GuardedResponse => ({ url: new URL('https://example.com'), status, contentType: 'application/json', body: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)) });

let db: TestDb;
let events: GatewayEvents;
let app: Express;
let heard: { name: string; payload: unknown }[];
let feed: { status: number; body: unknown };
let calls: string[];
const fetcher: Fetcher = (url) => {
  calls.push(url);
  return Promise.resolve(answer(feed.status, feed.body));
};

beforeEach(() => {
  db = createTestDb();
  events = new GatewayEvents();
  heard = [];
  calls = [];
  events.on('listings.new', (payload) => heard.push({ name: 'listings.new', payload }));
  feed = { status: 200, body: REMOTE_OK_FEED };
  app = createApp({
    prisma: db.prisma,
    whatsapp: { status: () => 'open', logout: () => Promise.resolve() },
    apiKey: OWNER_KEY,
    agentApiKey: AGENT_KEY,
    logger: silentLogger,
    mediaDir: join(tmpdir(), 'wag-collect-media-unused'),
    events,
  });
});
afterEach(async () => {
  await db.cleanup();
});

const addSite = (url = 'https://remoteok.com/remote-dev-jobs') => db.prisma.source.create({ data: { url, name: new URL(url).hostname, createdBy: 'owner', sweepEveryHours: 48 } });
const collector = () => new CollectService(db.prisma, silentLogger, events, fetcher, () => Promise.resolve());
const listingPage = z.object({ data: z.object({ items: z.array(z.object({ id: z.string(), url: z.string(), title: z.string(), company: z.string().nullable(), location: z.string().nullable(), sourceName: z.string(), description: z.string(), truncated: z.boolean(), state: z.string() })), nextCursor: z.string().nullable(), total: z.number() }) });

describe('reading the feeds', () => {
  it('knows which sites have a feed, by host, whatever page of the site was added', () => {
    expect(collectorFor('https://remoteok.com/remote-dev-jobs')?.id).toBe('remoteok');
    expect(collectorFor('https://www.workingnomads.com/jobs?category=development')?.id).toBe('workingnomads');
    expect(collectorFor('https://remotive.com/remote-jobs/software-dev')).toBeNull();
    expect(collectorFor('https://notremoteok.com/')).toBeNull();
  });

  it('turns feed HTML into plain text', () => {
    expect(htmlToText(TEXT)).toBe('Build and run TypeScript services & APIs for a remote team.\n- 3+ years');
  });

  it('keeps every usable listing, and only new ones wake the agent: a second read with nothing new is silent', async () => {
    const site = await addSite();
    const first = await collector().collect(site.id);
    expect(first).toMatchObject({ ok: true, read: 2, added: 2 });
    expect(heard).toEqual([{ name: 'listings.new', payload: { sourceId: site.id, name: 'remoteok.com', count: 2 } }]);
    expect(calls).toEqual(['https://remoteok.com/api']);

    const second = await collector().collect(site.id);
    expect(second).toMatchObject({ ok: true, read: 2, added: 0 });
    expect(heard).toHaveLength(1);
    expect(await db.prisma.sourceListing.count()).toBe(2);

    feed.body = [...REMOTE_OK_FEED, remoteOk(3)];
    expect((await collector().collect(site.id)).added).toBe(1);
    expect(heard.at(-1)?.payload).toMatchObject({ count: 1 });
  });

  it('restarts the site’s sweep clock itself, so the site is never due for the agent', async () => {
    const site = await addSite();
    expect((await new SourceService(db.prisma).get(site.id)).sweptBy).toBe('gateway');
    await collector().collectDue();
    const after = await new SourceService(db.prisma).get(site.id);
    expect(after).toMatchObject({ sweptBy: 'gateway', sweep: { state: 'scheduled' }, collectNote: expect.stringContaining('2 new') as string });
    // Not due again until the interval passes: no second read.
    await collector().collectDue();
    expect(calls).toHaveLength(1);
  });

  it('a listing the agent already reported as a job is not offered again', async () => {
    const site = await addSite('https://www.workingnomads.com/');
    feed.body = WORKING_NOMADS_FEED;
    await request(app).post('/api/jobs').set(AGENT).send({ url: 'https://www.workingnomads.com/job/go/1/', title: 'Frontend Developer', description: htmlToText(TEXT), sourceId: site.id }).expect(201);
    expect(await collector().collect(site.id)).toMatchObject({ read: 1, added: 0 });
    expect(heard).toEqual([]);
    expect((await db.prisma.sourceListing.findFirstOrThrow()).state).toBe('reported');
  });

  it.each([
    ['an error answer', 503, REMOTE_OK_FEED, 'answered 503'],
    ['something that is not JSON', 200, '<html>blocked</html>', 'not JSON'],
    ['an empty feed', 200, [{ legal: 'terms only' }], 'no listings'],
  ])('hands the round to the agent with the reason after %s, and tries again next round', async (_what, status, body, reason) => {
    const site = await addSite();
    feed = { status, body };
    const due: unknown[] = [];
    events.on('source.due', (payload) => due.push(payload));
    const sources = new SourceService(db.prisma, events);

    await collector().collectDue();
    const failed = await sources.get(site.id);
    expect(failed).toMatchObject({ sweptBy: 'agent', handedBack: true, gatewayHelp: true, sweep: { state: 'never' }, collectNote: expect.stringContaining(reason) as string });
    sources.announce(failed);
    // The owner reads the note too, so it says what went wrong; the watcher's line adds what the agent should do.
    expect(due).toEqual([expect.objectContaining({ sourceId: site.id, reason: expect.stringContaining(reason) as string, gatewayHelp: true })]);

    // The same round is the agent's: no second read every minute.
    await collector().collectDue();
    expect(calls).toHaveLength(1);

    // The agent swept it; when the owner asks for a sweep again, the gateway reads the feed first.
    await sources.recordCheck(site.id, 'Found 1, reported it.', false, new Date(Date.now() - 1000));
    feed = { status: 200, body: REMOTE_OK_FEED };
    await sources.requestSweep(site.id);
    await collector().collectDue();
    expect(calls).toHaveLength(2);
    expect(await sources.get(site.id)).toMatchObject({ sweptBy: 'gateway', handedBack: false, sweep: { state: 'scheduled' } });
  });

  it('removes listings a whole feed no longer has once they are 30 days old, unless they were acted on', async () => {
    const site = await addSite();
    feed.body = [remoteOk(1), remoteOk(2), remoteOk(3), remoteOk(4), remoteOk(5)];
    await collector().collect(site.id, new Date(Date.now() - 60_000));
    const urls = (n: number) => `https://remoteok.com/remote-jobs/backend-${String(n)}`;
    // 1 to 4 were first seen 31 days ago, 5 only 29 days ago, so a feed of only the newest jobs may have dropped it.
    await db.prisma.sourceListing.updateMany({ where: { url: { endsWith: 'backend-5' } }, data: { firstSeenAt: new Date(Date.now() - 29 * DAY) } });
    await db.prisma.sourceListing.updateMany({ where: { NOT: { url: { endsWith: 'backend-5' } } }, data: { firstSeenAt: new Date(Date.now() - 31 * DAY) } });
    await db.prisma.sourceListing.updateMany({ where: { url: { endsWith: 'backend-2' } }, data: { state: 'dismissed' } });
    await db.prisma.sourceListing.updateMany({ where: { url: { endsWith: 'backend-3' } }, data: { state: 'reported' } });

    feed.body = [remoteOk(1)];
    expect(await collector().collect(site.id)).toMatchObject({ ok: true, read: 1, added: 0 });
    const left = (await db.prisma.sourceListing.findMany({ orderBy: { url: 'asc' } })).map((row) => row.urlKey);
    expect(left).toEqual([1, 2, 3, 5].map((n) => urls(n).toLowerCase()));
  });

  it('a site whose listings cannot be saved fails its round alone: the others are read, and it waits for its next round', async () => {
    const broken = await addSite();
    const fine = await addSite('https://www.workingnomads.com/');
    // The first site's first listing cannot be saved.
    vi.spyOn(db.prisma.sourceListing, 'create').mockRejectedValueOnce(new Error('database is locked'));
    let reads = 0;
    const service = new CollectService(db.prisma, silentLogger, events, (url) => {
      reads += 1;
      return Promise.resolve(answer(200, url.includes('workingnomads') ? WORKING_NOMADS_FEED : REMOTE_OK_FEED));
    }, () => Promise.resolve());

    await service.collectDue();
    const sources = new SourceService(db.prisma);
    expect(await sources.get(broken.id)).toMatchObject({ sweptBy: 'agent', collectNote: expect.stringContaining('database is locked') as string });
    expect(await sources.get(fine.id)).toMatchObject({ sweptBy: 'gateway', sweep: { state: 'scheduled' } });
    expect(reads).toBe(2);

    await service.collectDue();
    expect(reads).toBe(2);
  });
});

describe('the agent judging listings', () => {
  it('lists new ones, makes a job from one that fits, and dismisses the rest', async () => {
    const site = await addSite();
    await collector().collect(site.id);

    const page = listingPage.parse((await request(app).get('/api/listings').set(AGENT).expect(200)).body);
    expect(page.data.total).toBe(2);
    expect(page.data.items[0]).toMatchObject({ title: 'Backend Engineer 1', company: 'Acme', location: null, sourceName: 'remoteok.com', truncated: false, state: 'new' });
    const [fits, not] = page.data.items;
    if (!fits || !not) throw new Error('Expected two listings');

    const made = await request(app).post(`/api/listings/${fits.id}/report`).set(AGENT).send({ note: 'TypeScript backend, remote.' }).expect(201);
    const job = z.object({ data: z.object({ id: z.string(), sourceId: z.string().nullable(), note: z.string().nullable(), createdBy: z.string() }) }).parse(made.body).data;
    expect(job).toMatchObject({ sourceId: site.id, note: 'TypeScript backend, remote.', createdBy: 'agent' });
    expect((await db.prisma.jobPost.findUniqueOrThrow({ where: { id: job.id } })).origin).toBe('website');
    // Safe to repeat.
    expect((await request(app).post(`/api/listings/${fits.id}/report`).set(AGENT).send({}).expect(200)).body).toMatchObject({ data: { id: job.id } });

    expect((await request(app).post('/api/listings/dismiss').set(AGENT).send({ ids: [not.id] }).expect(200)).body).toEqual({ data: { dismissed: 1 } });
    expect(listingPage.parse((await request(app).get('/api/listings').set(AGENT).expect(200)).body).data.total).toBe(0);
    // A dismissed listing stays dismissed when the feed brings it again.
    await collector().collect(site.id);
    expect(heard).toHaveLength(1);
    expect((await db.prisma.sourceListing.findUniqueOrThrow({ where: { id: not.id } })).state).toBe('dismissed');
  });

  it('cuts long text in lists and gives all of it one at a time', async () => {
    const site = await addSite();
    feed.body = [{ ...remoteOk(1), description: `<p>${'Long requirements. '.repeat(60)}</p>` }];
    await collector().collect(site.id);
    const [row] = listingPage.parse((await request(app).get('/api/listings').set(AGENT)).body).data.items;
    if (!row) throw new Error('Expected a listing');
    expect(row).toMatchObject({ truncated: true });
    expect(row.description.length).toBeLessThan(420);
    const full = await request(app).get(`/api/listings/${row.id}`).set(AGENT).expect(200);
    expect((full.body as { data: { description: string } }).data.description.length).toBeGreaterThan(1000);
  });

  it('refuses unknown ids and bad bodies', async () => {
    await request(app).get('/api/listings/missing').set(AGENT).expect(404);
    await request(app).post('/api/listings/missing/report').set(AGENT).send({}).expect(404);
    await request(app).post('/api/listings/dismiss').set(AGENT).send({ ids: [] }).expect(400);
    await request(app).post('/api/listings/dismiss').set(AGENT).send({ ids: ['missing'] }).expect(404);
    await request(app).get('/api/listings?state=gone').set(AGENT).expect(400);
    await request(app).get('/api/listings').expect(401);
  });
});
