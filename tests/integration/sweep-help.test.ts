import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { GatewayEvents } from '../../src/lib/events.js';
import type { GuardedResponse } from '../../src/lib/guarded-fetch.js';
import type { Fetcher } from '../../src/services/collect.service.js';
import { SourceService } from '../../src/services/source.service.js';
import { SweepHelpService } from '../../src/services/sweep-help.service.js';
import { silentLogger } from '../helpers/fixtures.js';
import { CHALLENGE, jobPage, listPage } from '../helpers/pages.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

/** W1-3: cheaper sweeps on sites the agent reads itself. Done when a second sweep is not offered what the first decided. */

const OWNER_KEY = 'owner-key-0123456789-0123456789-0123456789';
const AGENT_KEY = 'agent-key-0123456789-0123456789-0123456789';
const AGENT = { Authorization: `Bearer ${AGENT_KEY}` };
const SITE = 'https://www.myjobs.example.ng';

let db: TestDb;
let app: Express;
let calls: string[];
/** The answer for a request, by its address; anything else is a 404. */
let pages: Record<string, { status?: number; body: string; url?: string }>;
const fetcher: Fetcher = (url) => {
  calls.push(url);
  const page = pages[url];
  return Promise.resolve({
    url: new URL(page?.url ?? url),
    status: page ? (page.status ?? 200) : 404,
    contentType: 'text/html',
    body: Buffer.from(page?.body ?? 'not found'),
  } satisfies GuardedResponse);
};

beforeEach(() => {
  db = createTestDb();
  calls = [];
  pages = {};
  app = createApp({
    prisma: db.prisma,
    whatsapp: { status: () => 'open', logout: () => Promise.resolve() },
    apiKey: OWNER_KEY,
    agentApiKey: AGENT_KEY,
    logger: silentLogger,
    mediaDir: join(tmpdir(), 'wag-sweep-help-media-unused'),
    events: new GatewayEvents(),
  });
});
afterEach(async () => {
  await db.cleanup();
});

const addSite = () => db.prisma.source.create({ data: { url: `${SITE}/jobs`, name: 'My Jobs', createdBy: 'owner', sweepEveryHours: 24 } });
const check = z.object({ data: z.object({ new: z.array(z.string()), seen: z.number(), invalid: z.number() }) });
const seenUrls = async (sourceId: string, urls: string[]) => check.parse((await request(app).post(`/api/sources/${sourceId}/seen`).set(AGENT).send({ urls }).expect(200)).body).data;

describe('a second sweep skips what the first decided', () => {
  it('offers only listings that are not jobs, feed listings or passed over, comparing addresses without tracking', async () => {
    const site = await addSite();
    const urls = [1, 2, 3, 4, 5].map((n) => `${SITE}/job/developer-${String(n)}`);
    expect(await seenUrls(site.id, urls)).toEqual({ new: urls, seen: 0, invalid: 0 });

    // The first sweep: job 1 reported, jobs 2 and 3 passed over, a route saved.
    await request(app).post('/api/jobs').set(AGENT).send({ url: urls[0], title: 'Developer 1', description: 'A developer job with enough text.', sourceId: site.id }).expect(201);
    await request(app)
      .post(`/api/sources/${site.id}/checks`)
      .set(AGENT)
      .send({ note: 'Reported 1, passed over 2.', route: `${SITE}/jobs/software, newest first, 2 pages`, passedOver: [{ url: urls[1], title: 'Developer 2' }, { url: `${urls[2] ?? ''}?utm_source=share` }] })
      .expect(200);
    // A listing the gateway read from the site's feed counts too.
    await db.prisma.sourceListing.create({ data: { sourceId: site.id, url: urls[3] ?? '', urlKey: 'https://myjobs.example.ng/job/developer-4', title: 'Developer 4', description: 'From the feed, long enough.', contentHash: 'x' } });

    const second = await seenUrls(site.id, [...urls, `${urls[4] ?? ''}#apply`, 'not a url']);
    expect(second).toEqual({ new: [urls[4]], seen: 4, invalid: 1 });
  });

  it('keeps the route for the next sweep, in list_sources and in the due event, and clears it on ""', async () => {
    const site = await addSite();
    const due: unknown[] = [];
    const events = new GatewayEvents();
    events.on('source.due', (payload) => due.push(payload));
    await request(app).post(`/api/sources/${site.id}/checks`).set(AGENT).send({ note: 'Swept.', route: 'Software category, sort newest, 2 pages' }).expect(200);
    const listed = z.object({ data: z.object({ items: z.array(z.object({ route: z.string().nullable() })) }) }).parse((await request(app).get('/api/sources').set(AGENT)).body);
    expect(listed.data.items[0]?.route).toBe('Software category, sort newest, 2 pages');

    const sources = new SourceService(db.prisma, events);
    sources.announce(await sources.get(site.id));
    expect(due[0]).toMatchObject({ route: 'Software category, sort newest, 2 pages' });

    // A check without route keeps it; "" clears it.
    await request(app).post(`/api/sources/${site.id}/checks`).set(AGENT).send({ note: 'Swept again.' }).expect(200);
    expect((await sources.get(site.id)).route).toBe('Software category, sort newest, 2 pages');
    await request(app).post(`/api/sources/${site.id}/checks`).set(AGENT).send({ note: 'Site changed.', route: '' }).expect(200);
    expect((await sources.get(site.id)).route).toBeNull();
  });

  it('takes 200 long addresses at once, and refuses more', async () => {
    const site = await addSite();
    const many = Array.from({ length: 200 }, (_, n) => `${SITE}/job/${'long-title-'.repeat(60)}${String(n)}`);
    expect((await seenUrls(site.id, many)).new).toHaveLength(200);
    await request(app).post(`/api/sources/${site.id}/seen`).set(AGENT).send({ urls: [...many, `${SITE}/job/x`] }).expect(400);
    await request(app).post(`/api/sources/${site.id}/checks`).set(AGENT).send({ note: 'Many.', passedOver: many.map((url) => ({ url, title: 'A title' })) }).expect(200);
    expect(await db.prisma.seenListing.count()).toBe(200);
    await request(app).post('/api/sources/missing/seen').set(AGENT).send({ urls: many.slice(0, 1) }).expect(404);
  });
});

describe('read_page', () => {
  const help = () => new SweepHelpService(db.prisma, fetcher);
  const robots = (body: string, status = 200) => {
    pages[`${SITE}/robots.txt`] = { status, body };
  };

  it('gives a job page as its job data, without the page text', async () => {
    const site = await addSite();
    robots('User-agent: *\nDisallow: /*?\n');
    pages[`${SITE}/job/frontend-developer`] = { body: jobPage() };
    const read = await help().readPage(site.id, `${SITE}/job/frontend-developer`);
    expect(read).toMatchObject({ status: 'ok', text: null, links: [], postings: [{ title: 'Frontend Developer', company: 'Acme Ltd', salary: 'NGN 300,000 to 450,000 a month' }] });
  });

  it('gives a list page’s text and links, marking the ones already decided', async () => {
    const site = await addSite();
    robots('User-agent: *\nDisallow:\n');
    pages[`${SITE}/jobs/software`] = { body: listPage(['/job/a', '/job/b']) };
    await new SweepHelpService(db.prisma).recordPassedOver(site.id, [{ url: `${SITE}/job/a` }]);
    const read = await help().readPage(site.id, `${SITE}/jobs/software`);
    if (read.status !== 'ok') throw new Error(read.reason);
    expect(read.text).toContain('Software jobs');
    expect(read.links.filter((link) => link.url.includes('/job/'))).toEqual([
      { url: `${SITE}/job/a`, text: 'Developer job 1', seen: true },
      { url: `${SITE}/job/b`, text: 'Developer job 2', seen: false },
    ]);
    expect(read.links.some((link) => link.url.includes('other.example'))).toBe(false);
  });

  it('never fetches a page robots.txt disallows, and reads nothing when robots.txt is refused; once a day per site', async () => {
    const site = await addSite();
    robots('User-agent: *\nDisallow: /job/\n');
    const reader = help();
    expect(await reader.readPage(site.id, `${SITE}/job/a`)).toMatchObject({ status: 'not_allowed' });
    expect(await reader.readPage(site.id, `${SITE}/job/b`)).toMatchObject({ status: 'not_allowed' });
    expect(calls).toEqual([`${SITE}/robots.txt`]);

    robots('blocked', 403);
    expect(await help().readPage(site.id, `${SITE}/jobs`)).toMatchObject({ status: 'not_allowed' });
    // No robots.txt at all: everything may be read.
    pages = { [`${SITE}/jobs`]: { body: listPage([]) } };
    expect(await help().readPage(site.id, `${SITE}/jobs`)).toMatchObject({ status: 'ok' });
  });

  it('stops at a refusal, a bot check, a sign-in wall or another site, and says what to do instead', async () => {
    const site = await addSite();
    robots('User-agent: *\nDisallow:\n');
    pages[`${SITE}/a`] = { status: 403, body: 'no' };
    pages[`${SITE}/b`] = { body: CHALLENGE };
    pages[`${SITE}/c`] = { body: '<html>Sign in</html>', url: `${SITE}/login?next=/c` };
    pages[`${SITE}/d`] = { body: jobPage(), url: 'https://elsewhere.example/job' };
    const reader = help();
    expect(await reader.readPage(site.id, `${SITE}/a`)).toMatchObject({ status: 'blocked', reason: expect.stringContaining('browser') as string });
    expect(await reader.readPage(site.id, `${SITE}/b`)).toMatchObject({ status: 'blocked', reason: expect.stringContaining('bot check') as string });
    expect(await reader.readPage(site.id, `${SITE}/c`)).toMatchObject({ status: 'needs_sign_in', reason: expect.stringContaining('needsOwner') as string });
    expect(await reader.readPage(site.id, `${SITE}/d`)).toMatchObject({ status: 'failed' });
  });

  it('does not use a page that redirects to where robots.txt keeps the gateway off', async () => {
    const site = await addSite();
    robots('User-agent: *\nDisallow: /private/\n');
    pages[`${SITE}/job/1`] = { body: jobPage(), url: `${SITE}/private/job/1` };
    expect(await help().readPage(site.id, `${SITE}/job/1`)).toMatchObject({ status: 'not_allowed', reason: expect.stringContaining('redirects') as string });
  });

  it('refuses a source the owner turned off, and passed-over listings for a missing one', async () => {
    const site = await addSite();
    await db.prisma.source.update({ where: { id: site.id }, data: { enabled: false } });
    await request(app).get(`/api/sources/${site.id}/page`).query({ url: `${SITE}/job/1` }).set(AGENT).expect(400);
    await request(app).post('/api/sources/missing/checks').set(AGENT).send({ note: 'Swept.', passedOver: [{ url: `${SITE}/job/1` }] }).expect(404);
    expect(calls).toEqual([]);
  });

  it('reads only the source’s own site, through the API too', async () => {
    const site = await addSite();
    await request(app).get(`/api/sources/${site.id}/page`).query({ url: 'https://other.example/job/1' }).set(AGENT).expect(400);
    await request(app).get(`/api/sources/${site.id}/page`).query({ url: 'http://127.0.0.1:4100/api/jobs' }).set(AGENT).expect(400);
    await request(app).get(`/api/sources/${site.id}/page`).query({ url: 'file:///etc/passwd' }).set(AGENT).expect(400);
    await expect(help().readPage(site.id, 'https://evil-myjobs.example.ng/x')).rejects.toThrow('own site');
    expect(calls).toEqual([]);
    // A subdomain of the site is its own.
    robots('User-agent: *\nDisallow:\n');
    pages['https://careers.myjobs.example.ng/robots.txt'] = { body: '' };
    pages['https://careers.myjobs.example.ng/job/1'] = { body: jobPage() };
    expect(await help().readPage(site.id, 'https://careers.myjobs.example.ng/job/1')).toMatchObject({ status: 'ok' });
  });
});
