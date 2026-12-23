import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { GatewayEvents } from '../../src/lib/events.js';
import { createJobBodySchema, saveDraftBodySchema } from '../../src/schemas/api.schema.js';
import { DraftService } from '../../src/services/draft.service.js';
import { JobQueryService } from '../../src/services/job-query.service.js';
import { PairingService } from '../../src/services/pairing.service.js';
import { SourceService } from '../../src/services/source.service.js';
import { silentLogger } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const OWNER_KEY = 'owner-key-0123456789-0123456789-0123456789';
const AGENT_KEY = 'agent-key-0123456789-0123456789-0123456789';
const ORIGIN = 'https://app.example.com';
const body = z.object({
  data: z.strictObject({
    drafts: z.array(z.strictObject({ jobId: z.string(), version: z.number(), title: z.string(), company: z.string().nullable(), onWebsite: z.boolean() })),
    answers: z.array(z.strictObject({ id: z.string(), jobId: z.string(), outcome: z.enum(['interview', 'offer']), title: z.string(), company: z.string().nullable() })),
    sites: z.array(z.strictObject({ id: z.string(), name: z.string() })),
    newJobs: z.number(),
    browserTells: z.boolean(),
  }),
});

let db: TestDb;
let app: Express;
let jobs: JobQueryService;
let code: string;

beforeEach(() => {
  db = createTestDb();
  jobs = new JobQueryService(db.prisma);
  const pairing = new PairingService(db.prisma, silentLogger, { showCode: (shown) => { code = shown.code; } });
  app = createApp({
    prisma: db.prisma,
    whatsapp: { status: () => 'open', logout: () => Promise.resolve() },
    apiKey: OWNER_KEY,
    agentApiKey: AGENT_KEY,
    logger: silentLogger,
    mediaDir: join(tmpdir(), 'wag-attention-unused'),
    events: new GatewayEvents(),
    dashboardOrigins: [ORIGIN],
    pairing,
  });
});
afterEach(async () => {
  await db.cleanup();
});

const get = async (path = '/api/attention') => body.parse((await request(app).get(path).set('Authorization', `Bearer ${OWNER_KEY}`)).body).data;
const add = async (n: number) => (await jobs.create(createJobBodySchema.parse({ url: `https://jobs.example.com/${String(n)}`, title: 'Bookkeeper', company: 'Harbour & Finch', description: `Listing ${String(n)} alpha${String(n)} bravo${String(n)}` }), 'agent')).job;

describe('GET /api/attention', () => {
  it('is empty at first, and the owner’s alone', async () => {
    expect(await get()).toEqual({ drafts: [], answers: [], sites: [], newJobs: 0, browserTells: false });
    expect((await request(app).get('/api/attention').set('Authorization', `Bearer ${AGENT_KEY}`)).status).toBe(403);
  });

  it('names what waits, and counts jobs from the time asked', async () => {
    const before = new Date(Date.now() - 1000).toISOString();
    const job = await add(1);
    await new DraftService(db.prisma, jobs).save(job.id, saveDraftBodySchema.parse({ channel: 'email', to: 'hr@example.com', text: 'I have kept the books of two shops for five years. Can we talk this week?' }));
    const site = await new SourceService(db.prisma).create({ url: 'https://care.example.com' }, 'owner');
    await db.prisma.source.update({ where: { id: site.id }, data: { needsOwner: true } });
    expect(await get(`/api/attention?since=${encodeURIComponent(before)}`)).toMatchObject({
      drafts: [{ jobId: job.id, version: 1, title: 'Bookkeeper', company: 'Harbour & Finch', onWebsite: true }],
      sites: [{ id: site.id }],
      newJobs: 1,
    });
  });

  it('tells of an interview read in an email until the owner takes it back, and not of one they recorded themselves', async () => {
    const [mail, own] = [await add(1), await add(2)];
    for (const { id } of [mail, own]) await jobs.update(id, { status: 'applied' }, 'agent');
    const now = new Date();
    const reply = await db.prisma.emailReply.create({ data: { fingerprint: 'f', receivedAt: now, answeredAt: now, candidates: [], jobId: mail.id } });
    await jobs.recordReply(mail.id, { outcome: 'interview', at: now, replyId: reply.id }, 'agent');
    await jobs.setOutcome(own.id, { outcome: 'offer' }, 'owner');
    expect((await get()).answers).toMatchObject([{ jobId: mail.id, outcome: 'interview', title: 'Bookkeeper' }]);
    await jobs.setOutcome(mail.id, { outcome: null }, 'owner');
    expect((await get()).answers).toEqual([]);
  });

  it('knows when a paired browser tells the owner already', async () => {
    const start = await request(app).post('/api/pair/start').set('Origin', ORIGIN).send({ name: 'Chrome on Windows' });
    const paired = await request(app).post('/api/pair/confirm').set('Origin', ORIGIN).send({ pairingId: (start.body as { data: { pairingId: string } }).data.pairingId, code });
    const { secret } = (paired.body as { data: { secret: string } }).data;
    const tell = (key: string, pushOn: boolean) => request(app).put('/api/devices/current').set('Authorization', `Bearer ${key}`).send({ pushOn });
    expect((await tell(secret, true)).status).toBe(204);
    expect((await get()).browserTells).toBe(true);
    expect((await tell(secret, false)).status).toBe(204);
    expect((await get()).browserTells).toBe(false);
    expect([(await tell(OWNER_KEY, true)).status, (await tell(AGENT_KEY, true)).status]).toEqual([400, 403]);
  });
});
