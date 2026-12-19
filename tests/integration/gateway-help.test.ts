import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { GatewayEvents } from '../../src/lib/events.js';
import type { GuardedResponse } from '../../src/lib/guarded-fetch.js';
import { updateSourceBodySchema } from '../../src/schemas/api.schema.js';
import { CollectService, type Fetcher } from '../../src/services/collect.service.js';
import { SourceService } from '../../src/services/source.service.js';
import { SweepHelpService } from '../../src/services/sweep-help.service.js';
import { silentLogger } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

/** W1-4: the owner chooses per site between "Gateway helps" and "Your agent only"; the gateway keeps out of the second. */

const OWNER_KEY = 'owner-key-0123456789-0123456789-0123456789';
const AGENT_KEY = 'agent-key-0123456789-0123456789-0123456789';
const OWNER = { Authorization: `Bearer ${OWNER_KEY}` };
const AGENT = { Authorization: `Bearer ${AGENT_KEY}` };
/** A site with a jobs feed the gateway reads itself (W1-1). */
const FEED_SITE = 'https://remoteok.com/remote-dev-jobs';
const FEED = [{ legal: 'terms' }, { id: '1', position: 'Backend Engineer', company: 'Acme', description: '<p>Build TypeScript services for a remote team, long enough.</p>', url: 'https://remoteok.com/remote-jobs/backend-1' }];

let db: TestDb;
let events: GatewayEvents;
let app: Express;
let calls: string[];
const fetcher: Fetcher = (url) => {
  calls.push(url);
  return Promise.resolve({ url: new URL(url), status: 200, contentType: 'application/json', body: Buffer.from(JSON.stringify(FEED)) } satisfies GuardedResponse);
};

beforeEach(() => {
  db = createTestDb();
  events = new GatewayEvents();
  calls = [];
  app = createApp({
    prisma: db.prisma,
    whatsapp: { status: () => 'open', logout: () => Promise.resolve() },
    apiKey: OWNER_KEY,
    agentApiKey: AGENT_KEY,
    logger: silentLogger,
    mediaDir: join(tmpdir(), 'wag-gateway-help-media-unused'),
    events,
  });
});
afterEach(async () => {
  await db.cleanup();
});

const addSite = (url = FEED_SITE, gatewayHelp = true) => db.prisma.source.create({ data: { url, name: new URL(url).hostname, createdBy: 'owner', sweepEveryHours: 24, gatewayHelp } });

describe('the owner chooses who reads a site', () => {
  it('lets the owner key switch a site to "Your agent only" and back, with nothing else in the request', async () => {
    const site = await addSite();
    const off = await request(app).patch(`/api/sources/${site.id}`).set(OWNER).send({ gatewayHelp: false }).expect(200);
    expect(off.body).toMatchObject({ data: { id: site.id, gatewayHelp: false, sweptBy: 'agent', handedBack: false } });
    const on = await request(app).patch(`/api/sources/${site.id}`).set(OWNER).send({ gatewayHelp: true }).expect(200);
    expect(on.body).toMatchObject({ data: { gatewayHelp: true, sweptBy: 'gateway' } });
  });

  it('refuses the choice from an agent key, and an empty change', async () => {
    const site = await addSite();
    const refused = await request(app).patch(`/api/sources/${site.id}`).set(AGENT).send({ gatewayHelp: false }).expect(403);
    expect(refused.body).toMatchObject({ code: 'FORBIDDEN' });
    await request(app).patch(`/api/sources/${site.id}`).set(OWNER).send({}).expect(400);
    expect((await db.prisma.source.findUniqueOrThrow({ where: { id: site.id } })).gatewayHelp).toBe(true);
  });

  it('keeps the choice off the shared schema, which the hosted server also uses', () => {
    expect(updateSourceBodySchema.safeParse({ gatewayHelp: false }).success).toBe(false);
  });
});

describe('a site on "Your agent only"', () => {
  it('is never read by the gateway, so it is the agent\'s to sweep, with no handed-back reason from an old read', async () => {
    const site = await addSite(FEED_SITE, false);
    // A note from a read before the owner chose: it must not reach the agent as a reason.
    await db.prisma.source.update({ where: { id: site.id }, data: { collectedAt: new Date(Date.now() - 60_000), collectFailed: true, collectNote: 'The gateway could not read the feed: it answered 503.' } });
    const collector = new CollectService(db.prisma, silentLogger, events, fetcher, () => Promise.resolve());
    await collector.collectDue();
    expect(await collector.collect(site.id)).toMatchObject({ ok: false });
    expect(calls).toEqual([]);

    const due: unknown[] = [];
    events.on('source.due', (payload) => due.push(payload));
    const sources = new SourceService(db.prisma, events);
    const dto = await sources.get(site.id);
    expect(dto).toMatchObject({ gatewayHelp: false, sweptBy: 'agent', handedBack: false, sweep: { state: 'never' } });
    sources.announce(dto);
    expect(due).toEqual([expect.objectContaining({ sourceId: site.id, gatewayHelp: false, reason: null })]);
  });

  it('gets no page reads or listing checks from the gateway, and nothing is fetched', async () => {
    const site = await addSite('https://www.myjobs.example.ng/jobs', false);
    const read = await request(app).get(`/api/sources/${site.id}/page`).query({ url: 'https://www.myjobs.example.ng/jobs' }).set(AGENT).expect(409);
    expect(read.body).toMatchObject({ code: 'CONFLICT', message: expect.stringContaining('your agent only') as string });
    await request(app).post(`/api/sources/${site.id}/seen`).set(AGENT).send({ urls: ['https://www.myjobs.example.ng/job/1'] }).expect(409);
    await expect(new SweepHelpService(db.prisma, fetcher).recordPassedOver(site.id, [{ url: 'https://www.myjobs.example.ng/job/1' }])).rejects.toMatchObject({ status: 409 });
    expect(calls).toEqual([]);
  });

  it('still takes the agent\'s check: its passed-over count is kept, the listings are not', async () => {
    const site = await addSite('https://www.myjobs.example.ng/jobs', false);
    const body = await request(app)
      .post(`/api/sources/${site.id}/checks`)
      .set(AGENT)
      .send({ note: 'Passed over 2.', passedOver: [{ url: 'https://www.myjobs.example.ng/job/1' }, { url: 'https://www.myjobs.example.ng/job/2' }] })
      .expect(200);
    expect(body.body).toMatchObject({ data: { lastPassedOverCount: 2, lastReportedCount: 0 } });
    expect(await db.prisma.seenListing.count()).toBe(0);
  });
});

describe("the agent's last check keeps its counts", () => {
  it('counts the jobs reported since the check before, and leaves passed over unknown when the agent does not say', async () => {
    const site = await addSite('https://www.myjobs.example.ng/jobs');
    const sources = new SourceService(db.prisma, events);
    await sources.recordCheck(site.id, 'First sweep.', false, new Date(Date.now() - 60_000));
    for (const n of [1, 2]) {
      await request(app).post('/api/jobs').set(AGENT).send({ url: `https://www.myjobs.example.ng/job/${String(n)}`, title: `Developer ${String(n)}`, description: 'A developer job with enough text.', sourceId: site.id }).expect(201);
    }
    const second = await request(app).post(`/api/sources/${site.id}/checks`).set(AGENT).send({ note: 'Reported 2.' }).expect(200);
    expect(second.body).toMatchObject({ data: { lastReportedCount: 2, lastPassedOverCount: null } });
    const third = await request(app).post(`/api/sources/${site.id}/checks`).set(AGENT).send({ note: 'Nothing new.', passedOver: [] }).expect(200);
    expect(third.body).toMatchObject({ data: { lastReportedCount: 0, lastPassedOverCount: 0 } });
  });
});

describe("a site the gateway reads shows its listings, and Sweep now is the gateway's own", () => {
  it('counts the listings it holds, apart from the jobs reported from them', async () => {
    const site = await addSite();
    const before = await request(app).get(`/api/sources/${site.id}`).set(OWNER).expect(200);
    expect(before.body).toMatchObject({ data: { listingCount: 0, jobCount: 0 } });
    await new CollectService(db.prisma, silentLogger, events, fetcher, () => Promise.resolve()).collect(site.id);
    const after = await request(app).get(`/api/sources/${site.id}`).set(OWNER).expect(200);
    expect(after.body).toMatchObject({ data: { listingCount: 1, jobCount: 0, sweptBy: 'gateway' } });
  });

  it('answers Sweep now with a site the gateway reads itself, so the dashboard can say so', async () => {
    const site = await addSite();
    const asked = await request(app).post(`/api/sources/${site.id}/sweep`).set(OWNER).expect(200);
    expect(asked.body).toMatchObject({ data: { sweptBy: 'gateway', handedBack: false } });
  });
});
