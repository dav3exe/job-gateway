import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { GatewayEvents } from '../../src/lib/events.js';
import type { GuardedResponse } from '../../src/lib/guarded-fetch.js';
import { CollectService, type Fetcher } from '../../src/services/collect.service.js';
import { SourceService } from '../../src/services/source.service.js';
import { himalayasJob, wwrFeed, wwrItem } from '../helpers/feeds.js';
import { silentLogger } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

/** W1-2: Himalayas searched by what the owner wants, We Work Remotely's RSS, and richer, cheaper listings. */

const OWNER_KEY = 'owner-key-0123456789-0123456789-0123456789';
const AGENT_KEY = 'agent-key-0123456789-0123456789-0123456789';
const AGENT = { Authorization: `Bearer ${AGENT_KEY}` };
const DAY = 86_400_000;

let db: TestDb;
let events: GatewayEvents;
let app: Express;
let heard: unknown[];
let calls: string[];
/** The answer for a request, by the start of its address. */
let routes: Record<string, (url: URL) => { status: number; body: string }>;
const fetcher: Fetcher = (url) => {
  calls.push(url);
  const route = Object.entries(routes).find(([prefix]) => url.startsWith(prefix));
  const answer = route ? route[1](new URL(url)) : { status: 404, body: 'not found' };
  return Promise.resolve({ url: new URL(url), status: answer.status, contentType: 'application/json', body: Buffer.from(answer.body) } satisfies GuardedResponse);
};
const json = (body: unknown) => ({ status: 200, body: JSON.stringify(body) });

beforeEach(() => {
  db = createTestDb();
  events = new GatewayEvents();
  heard = [];
  calls = [];
  waits = [];
  routes = {};
  events.on('listings.new', (payload) => heard.push(payload));
  app = createApp({
    prisma: db.prisma,
    whatsapp: { status: () => 'open', logout: () => Promise.resolve() },
    apiKey: OWNER_KEY,
    agentApiKey: AGENT_KEY,
    logger: silentLogger,
    mediaDir: join(tmpdir(), 'wag-feeds-media-unused'),
    events,
  });
});
afterEach(async () => {
  await db.cleanup();
});

const addSite = (url: string, searchFor: string | null = null, name = new URL(url).hostname) =>
  db.prisma.source.create({ data: { url, name, searchFor, createdBy: 'owner', sweepEveryHours: 48 } });
let waits: number[];
const collector = () => new CollectService(db.prisma, silentLogger, events, fetcher, (ms) => {
  waits.push(ms);
  return Promise.resolve();
});
const rowSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  truncated: z.boolean(),
  details: z.record(z.string(), z.unknown()),
  matches: z.array(z.string()),
  alsoOn: z.array(z.string()),
  expiresAt: z.string().nullable(),
});
const listPage = async (query = '') => z.object({ data: z.object({ items: z.array(rowSchema), total: z.number() }) }).parse((await request(app).get(`/api/listings${query}`).set(AGENT).expect(200)).body).data;

describe('Himalayas', () => {
  it('a search that finds nothing is an answer: the round is done and the agent is not woken or handed the site', async () => {
    const site = await addSite('https://himalayas.app/jobs', 'Rust compiler engineer');
    routes['https://himalayas.app/jobs/api/search'] = () => json({ jobs: [], totalCount: 0 });
    const result = await collector().collect(site.id);
    expect(result).toMatchObject({ ok: true, read: 0, added: 0, note: expect.stringContaining('found no listings') as string });
    expect(heard).toEqual([]);
    expect(await new SourceService(db.prisma).get(site.id)).toMatchObject({ sweptBy: 'gateway', sweep: { state: 'scheduled' } });
  });

  it('an answer in an unknown shape hands the round to the agent', async () => {
    const site = await addSite('https://himalayas.app/jobs', 'react');
    routes['https://himalayas.app/jobs/api/search'] = () => json({ error: 'try later' });
    expect(await collector().collect(site.id)).toMatchObject({ ok: false, note: expect.stringContaining('shape') as string });
    expect(await new SourceService(db.prisma).get(site.id)).toMatchObject({ sweptBy: 'agent' });
  });

  it('searches each keyword group, stops paging at jobs it already has, and offers only new ones', async () => {
    const site = await addSite('https://himalayas.app/jobs', 'backend engineer, node.js');
    let newest = 2;
    // Page 1 is the newest jobs; a later round's page 1 starts with new ones and runs into known ones.
    routes['https://himalayas.app/jobs/api/search'] = (url) => {
      const page = Number(url.searchParams.get('page'));
      const first = newest - (page - 1) * 2;
      return json({ jobs: [first, first - 1].filter((n) => n > 0).map((n) => himalayasJob(n)) });
    };
    expect(await collector().collect(site.id)).toMatchObject({ ok: true, read: 2, added: 2 });
    // Two groups; each ended at the empty page 2. A pause between requests, none before the first.
    expect(calls.filter((url) => url.includes('q=backend+engineer'))).toHaveLength(2);
    expect(calls.filter((url) => url.includes('q=node.js'))).toHaveLength(2);
    expect(waits).toEqual([1000, 1000, 1000]);

    calls = [];
    newest = 3;
    const second = await collector().collect(site.id);
    expect(second).toMatchObject({ added: 1 });
    expect(heard.at(-1)).toMatchObject({ count: 1 });
    // Group 1: page 1 had job 3 (new), page 2 nothing new, page 3 empty. Group 2: two pages in a row with nothing new.
    expect(calls).toHaveLength(5);
  });

  it('keeps the first read small, then pages on in later rounds while pages bring new jobs, and says when it stops early', async () => {
    const site = await addSite('https://himalayas.app/jobs', 'backend');
    let newest = 100;
    // Two jobs a page, newest first.
    routes['https://himalayas.app/jobs/api/search'] = (url) => {
      const first = newest - (Number(url.searchParams.get('page')) - 1) * 2;
      return json({ jobs: [first, first - 1].filter((n) => n > 0).map((n) => himalayasJob(n)) });
    };
    expect(await collector().collect(site.id)).toMatchObject({ added: 4 });
    expect(calls).toHaveLength(2);

    // 8 new jobs since: pages 1 to 4 are new, then two pages of stored ones end the search.
    calls = [];
    newest = 108;
    await db.prisma.source.update({ where: { id: site.id }, data: { sweepRequestedAt: new Date() } });
    expect(await collector().collect(site.id)).toMatchObject({ added: 8, note: expect.not.stringContaining('Stopped') as string });
    expect(calls).toHaveLength(6);

    // 20 new since: all 6 pages are new, so the search stops at the cap and the note says so.
    calls = [];
    newest = 128;
    await db.prisma.source.update({ where: { id: site.id }, data: { sweepRequestedAt: new Date() } });
    const later = await collector().collect(site.id);
    expect(later.added).toBe(12);
    expect(calls).toHaveLength(6);
    expect(later.note).toContain('Stopped at 6 pages while still finding new jobs for: backend');
  });

  it('names the keyword groups it did not search, and turns level words into the seniority filter', async () => {
    const site = await addSite('https://himalayas.app/jobs', 'react, vue, angular, svelte, solid, entry or mid level');
    routes['https://himalayas.app/jobs/api/search'] = () => json({ jobs: [] });
    const result = await collector().collect(site.id);
    expect(result.note).toContain('Not searched this round (at most 4 groups): solid.');
    expect(calls).toHaveLength(4);
    expect(calls.every((url) => new URL(url).searchParams.get('seniority') === 'Entry-level,Mid-level')).toBe(true);
  });

  it('never offers an expired listing, hides one once it expires, and removes it at the next round', async () => {
    const site = await addSite('https://himalayas.app/jobs', 'backend');
    const soon = new Date(Date.now() + DAY);
    routes['https://himalayas.app/jobs/api/search'] = (url) =>
      json({ jobs: url.searchParams.get('page') === '1' ? [himalayasJob(1, { expiryDate: (Date.now() - DAY) / 1000 }), himalayasJob(2, { expiryDate: soon.getTime() / 1000 })] : [] });
    expect(await collector().collect(site.id)).toMatchObject({ added: 1 });
    expect((await listPage()).items.map((row) => row.title)).toEqual(['Backend Engineer 2']);

    const later = new Date(soon.getTime() + DAY);
    await db.prisma.source.update({ where: { id: site.id }, data: { sweepRequestedAt: later } });
    await collector().collect(site.id, later);
    expect(await db.prisma.sourceListing.count()).toBe(0);
  });

  it('passes the feed’s details to the job, apply link unchanged, with the agent’s own values winning', async () => {
    const site = await addSite('https://himalayas.app/jobs', 'backend');
    routes['https://himalayas.app/jobs/api/search'] = (url) => json({ jobs: url.searchParams.get('page') === '1' ? [himalayasJob(1, { minSalary: 50000, maxSalary: 70000 })] : [] });
    await collector().collect(site.id);
    const [row] = (await listPage()).items;
    if (!row) throw new Error('Expected a listing');
    expect(row).toMatchObject({ matches: ['backend'], details: { applyUrl: 'https://himalayas.app/companies/acme/jobs/backend-engineer-1?utm_source=api' } });

    await request(app).post(`/api/listings/${row.id}/report`).set(AGENT).send({ extracted: { salary: 'NGN equivalent agreed' } }).expect(201);
    const job = await db.prisma.jobPost.findFirstOrThrow();
    const extracted = z.record(z.string(), z.unknown()).parse(job.extracted);
    expect(extracted).toMatchObject({
      salary: 'NGN equivalent agreed',
      applyUrl: 'https://himalayas.app/companies/acme/jobs/backend-engineer-1?utm_source=api',
      jobType: 'Full Time',
      expiresAt: '2027-02-01T00:00:00.000Z',
    });
    expect(job.url).toBe('https://himalayas.app/companies/acme/jobs/backend-engineer-1');
  });
});

describe('We Work Remotely, and the agent’s cheaper view', () => {
  it('reads a category feed and gives brief rows without text, up to 100 a page', async () => {
    const site = await addSite('https://weworkremotely.com/categories/remote-back-end-programming-jobs', 'node.js');
    routes['https://weworkremotely.com/categories/remote-back-end-programming-jobs.rss'] = () => ({ status: 200, body: wwrFeed([wwrItem(1), wwrItem(2)]) });
    expect(await collector().collect(site.id)).toMatchObject({ ok: true, read: 2, added: 2 });

    const brief = await listPage('?brief=true');
    expect(brief.items).toHaveLength(2);
    expect(brief.items[0]).toMatchObject({ description: '', truncated: true, matches: ['node.js'], details: { jobType: 'Full-Time' } });
    await request(app).get('/api/listings?limit=80').set(AGENT).expect(400);
    await request(app).get('/api/listings?brief=true&limit=100').set(AGENT).expect(200);
  });

  it('shows the same company and title seen on another site, without hiding either', async () => {
    const wwr = await addSite('https://weworkremotely.com/', null, 'We Work Remotely');
    const hima = await addSite('https://himalayas.app/jobs', 'backend', 'Himalayas');
    routes['https://weworkremotely.com/remote-jobs.rss'] = () => ({ status: 200, body: wwrFeed([wwrItem(1)]) });
    routes['https://himalayas.app/jobs/api/search'] = (url) =>
      json({ jobs: url.searchParams.get('page') === '1' ? [himalayasJob(1, { title: 'Backend Engineer & API Lead' })] : [] });
    await collector().collect(wwr.id);
    await collector().collect(hima.id);
    const rows = (await listPage()).items;
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.alsoOn).sort()).toEqual([['Himalayas'], ['We Work Remotely']]);
  });
});
