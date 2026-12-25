import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { GatewayEvents } from '../../src/lib/events.js';
import { IngestService } from '../../src/services/ingest.service.js';
import { JobService } from '../../src/services/job.service.js';
import { JobQueryService } from '../../src/services/job-query.service.js';
import { createJobBodySchema } from '../../src/schemas/api.schema.js';
import { normalizeMessage } from '../../src/whatsapp/normalize.js';
import { silentLogger, syntheticMessage } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const OWNER_KEY = 'owner-key-0123456789-0123456789-0123456789';
const AGENT_KEY = 'agent-key-0123456789-0123456789-0123456789';
const OWNER = { Authorization: `Bearer ${OWNER_KEY}` };
const AGENT = { Authorization: `Bearer ${AGENT_KEY}` };
const GROUP = '934ac5b5@g.us';

/** Response contracts: parsing every body also checks the documented shape. */
const errorBody = z.object({ message: z.string(), code: z.string() });
const jobItem = z.object({
  id: z.string(),
  status: z.string(),
  note: z.string().nullable(),
  extracted: z.unknown(),
  duplicateOfId: z.string().nullable(),
  createdBy: z.string(),
  sourceId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  statusChangedAt: z.string().nullable(),
  post: z.object({
    messageId: z.string().nullable(),
    source: z.string().nullable(),
    chatName: z.string().nullable(),
    platform: z.string(),
    type: z.string(),
    text: z.string().nullable(),
    ocrText: z.string().nullable(),
    links: z.array(z.string()),
    emails: z.array(z.string()),
    isForwarded: z.boolean(),
    sentAt: z.string(),
    deletedAt: z.string().nullable(),
    mediaUrl: z.string().nullable(),
    url: z.string().nullable(),
  }),
});
const jobBody = z.object({ data: jobItem });
const jobPage = z.object({ data: z.object({ items: z.array(jobItem), nextCursor: z.string().nullable() }) });
const sourceItem = z.object({
  id: z.string(),
  kind: z.string(),
  name: z.string(),
  url: z.string(),
  searchFor: z.string().nullable(),
  enabled: z.boolean(),
  createdBy: z.string(),
  lastCheckedAt: z.string().nullable(),
  lastCheckNote: z.string().nullable(),
  jobCount: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
const sourceBody = z.object({ data: sourceItem });

const LISTING = {
  url: 'https://www.Indeed.com/viewjob?jk=abc123&utm_source=agent#top',
  title: 'Backend Engineer (Node.js)',
  company: 'Acme',
  location: 'Lagos (remote)',
  description: 'Build and run Node.js and TypeScript services. 3+ years of experience. Apply on the listing page.',
};
const NORMALIZED_URL = 'https://indeed.com/viewjob?jk=abc123';

let db: TestDb;
let app: Express;
let ingest: IngestService;

function groupPost(id: string, text: string) {
  const result = normalizeMessage(
    syntheticMessage({ remoteJid: GROUP, participant: 'd71bc964@lid', id, timestamp: 1_764_684_000, message: { conversation: text } }),
  );
  if (!result.ok) throw new Error(result.reason);
  return result.event;
}

beforeEach(async () => {
  db = createTestDb();
  ingest = new IngestService(db.prisma, { targetGroupName: 'reerac', selfMarker: 'testing 1 2 3' }, silentLogger);
  await ingest.upsertChats([{ jid: GROUP, type: 'group', name: 'Reerac Group 5' }]);
  app = createApp({
    prisma: db.prisma,
    whatsapp: { status: () => 'open', logout: () => Promise.resolve() },
    apiKey: OWNER_KEY,
    agentApiKey: AGENT_KEY,
    logger: silentLogger,
    mediaDir: join(tmpdir(), 'wag-agent-media-unused'),
    events: new GatewayEvents(),
  });
});

afterEach(async () => {
  await db.cleanup();
});

describe('POST /api/jobs (agent reports a website job)', () => {
  it('creates the job with 201, a normalised url, and the agent as creator', async () => {
    const res = await request(app).post('/api/jobs').set(AGENT).send(LISTING);

    expect(res.status).toBe(201);
    const job = jobBody.parse(res.body).data;
    expect(job).toMatchObject({ status: 'new', createdBy: 'agent', sourceId: null, statusChangedAt: null });
    expect(job.extracted).toEqual({ role: LISTING.title, company: 'Acme', location: 'Lagos (remote)' });
    expect(job.post).toMatchObject({ messageId: null, source: 'website', chatName: 'indeed.com', url: NORMALIZED_URL, text: LISTING.description });
    expect(job.post.links[0]).toBe(NORMALIZED_URL);
  });

  it('is safe to repeat: the same listing returns the stored job with 200', async () => {
    const first = jobBody.parse((await request(app).post('/api/jobs').set(AGENT).send(LISTING)).body).data;
    const again = await request(app)
      .post('/api/jobs')
      .set(AGENT)
      .send({ ...LISTING, url: 'https://indeed.com/viewjob?utm_campaign=x&jk=abc123' });

    expect(again.status).toBe(200);
    expect(jobBody.parse(again.body).data.id).toBe(first.id);
    expect(await db.prisma.jobPost.count()).toBe(1);
  });

  it.each(['javascript:alert(1)', 'data:text/html,hi', 'ftp://jobs.example/1', 'not a url'])('rejects %s with 400', async (url) => {
    const res = await request(app).post('/api/jobs').set(AGENT).send({ ...LISTING, url });

    expect(res.status).toBe(400);
    expect(errorBody.parse(res.body).code).toBe('VALIDATION_ERROR');
    expect(await db.prisma.jobPost.count()).toBe(0);
  });

  it('rejects fields it does not know and the gateway-only duplicate status', async () => {
    const extra = await request(app).post('/api/jobs').set(AGENT).send({ ...LISTING, createdBy: 'owner' });
    const duplicate = await request(app).post('/api/jobs').set(AGENT).send({ ...LISTING, status: 'duplicate' });

    expect(extra.status).toBe(400);
    expect(duplicate.status).toBe(400);
  });

  it('returns 404 for a source that does not exist', async () => {
    const res = await request(app).post('/api/jobs').set(AGENT).send({ ...LISTING, sourceId: 'missing' });

    expect(res.status).toBe(404);
    expect(errorBody.parse(res.body)).toEqual({ message: 'Source not found.', code: 'NOT_FOUND' });
  });

  it('records a job reported as already applied as a decision', async () => {
    await request(app).post('/api/jobs').set(AGENT).send({ ...LISTING, status: 'applied', note: 'Applied on Indeed' });

    const decided = jobPage.parse((await request(app).get('/api/jobs?sort=decided').set(OWNER)).body).data.items;
    expect(decided).toHaveLength(1);
    expect(decided[0]).toMatchObject({ status: 'applied', note: 'Applied on Indeed' });
    expect(decided[0]?.statusChangedAt).not.toBeNull();
  });

  it('records the owner as creator when the owner key is used', async () => {
    const res = await request(app).post('/api/jobs').set(OWNER).send(LISTING);

    expect(jobBody.parse(res.body).data.createdBy).toBe('owner');
  });

  it('lists website jobs next to chat jobs, filters them, and counts them in the summary', async () => {
    await ingest.ingest([groupPost('G1', 'Hiring: Data analyst. Apply at https://acme.example/jobs/analyst-7 before Friday.')], 'live');
    await new JobService(db.prisma, silentLogger).detectNew();
    await request(app).post('/api/jobs').set(AGENT).send(LISTING);

    const all = jobPage.parse((await request(app).get('/api/jobs').set(OWNER)).body).data.items;
    const web = jobPage.parse((await request(app).get('/api/jobs?source=website').set(OWNER)).body).data.items;
    const group = jobPage.parse((await request(app).get('/api/jobs?source=job_source').set(OWNER)).body).data.items;
    const summary = z.object({ data: z.object({ new: z.number() }) }).parse((await request(app).get('/api/jobs/summary').set(OWNER)).body);

    expect(all.map((job) => job.post.source).sort()).toEqual(['job_source', 'website']);
    expect(web.map((job) => job.post.url)).toEqual([NORMALIZED_URL]);
    expect(group.map((job) => job.post.chatName)).toEqual(['Reerac Group 5']);
    expect(summary.data.new).toBe(2);

    const byPlatform = async (platform: string) =>
      jobPage.parse((await request(app).get(`/api/jobs?platform=${platform}`).set(OWNER)).body).data.items.map((job) => job.post.platform);
    expect(await byPlatform('web')).toEqual(['web']);
    expect(await byPlatform('whatsapp')).toEqual(['whatsapp']);
    expect(await byPlatform('telegram')).toEqual([]);

    // A job read from an alert email is created by the gateway itself and reports platform "email".
    await new JobQueryService(db.prisma).create(
      createJobBodySchema.parse({ url: 'https://www.linkedin.com/jobs/view/42', title: 'Data Engineer', description: 'Data Engineer. From a LinkedIn job alert email.' }),
      'gateway',
    );
    expect(await byPlatform('email')).toEqual(['email']);
    expect(await byPlatform('web')).toEqual(['web']);
    // Several sources at once.
    expect((await byPlatform('whatsapp,email')).sort()).toEqual(['email', 'whatsapp']);
    expect((await request(app).get('/api/jobs?platform=fax').set(OWNER)).status).toBe(400);
  });
});

describe('job detection with website jobs stored', () => {
  it('still detects new group posts, and marks a group repost of a reported listing as its duplicate', async () => {
    const web = jobBody.parse((await request(app).post('/api/jobs').set(AGENT).send(LISTING)).body).data;
    await ingest.ingest(
      [
        groupPost('NEW', 'We are hiring a Product Designer. Send your CV and portfolio to design@studio.example. Remote, full-time.'),
        groupPost('REPOST', `Backend Engineer role at Acme, Lagos. Apply here: ${NORMALIZED_URL} (remote ok, 3+ years experience)`),
      ],
      'live',
    );

    const stats = await new JobService(db.prisma, silentLogger).detectNew();

    expect(stats).toEqual({ created: 1, duplicates: 1, notJobs: 0 });
    const repost = await db.prisma.jobPost.findFirstOrThrow({ where: { message: { waMessageId: 'REPOST' } } });
    expect(repost).toMatchObject({ status: 'duplicate', duplicateOfId: web.id });
  });

  it('marks a website report of a group job as its duplicate', async () => {
    await ingest.ingest([groupPost('G1', 'Hiring: Backend Engineer at Acme. Apply: https://acme.example/careers/backend-42 . Lagos or remote, 3+ years.')], 'live');
    await new JobService(db.prisma, silentLogger).detectNew();
    const original = await db.prisma.jobPost.findFirstOrThrow();

    const res = await request(app)
      .post('/api/jobs')
      .set(AGENT)
      .send({ ...LISTING, url: 'https://acme.example/careers/backend-42', status: 'applied' });

    expect(res.status).toBe(201);
    expect(jobBody.parse(res.body).data).toMatchObject({ status: 'duplicate', duplicateOfId: original.id, statusChangedAt: null });
  });
});

describe('sources', () => {
  async function addSource(headers = OWNER, body: Record<string, unknown> = { url: 'https://www.indeed.com/jobs?q=backend' }) {
    return request(app).post('/api/sources').set(headers).send(body);
  }

  it('adds a pasted site with 201, naming it after its host', async () => {
    const res = await addSource(OWNER, { url: ' https://www.indeed.com/jobs?q=backend&utm_medium=x ', searchFor: 'Remote Node.js roles' });

    expect(res.status).toBe(201);
    expect(sourceBody.parse(res.body).data).toMatchObject({
      kind: 'website',
      name: 'indeed.com',
      url: 'https://indeed.com/jobs?q=backend',
      searchFor: 'Remote Node.js roles',
      enabled: true,
      createdBy: 'owner',
      jobCount: 0,
      lastCheckedAt: null,
    });
  });

  it('refuses the same site twice with 409', async () => {
    await addSource();
    const res = await addSource(AGENT, { url: 'https://indeed.com/jobs?q=backend' });

    expect(res.status).toBe(409);
    expect(errorBody.parse(res.body).code).toBe('CONFLICT');
  });

  it('records an agent check and counts the jobs reported from it', async () => {
    const source = sourceBody.parse((await addSource()).body).data;
    await request(app).post('/api/jobs').set(AGENT).send({ ...LISTING, sourceId: source.id });

    const checked = await request(app).post(`/api/sources/${source.id}/checks`).set(AGENT).send({ note: 'Found 1 new job.' });

    expect(checked.status).toBe(200);
    expect(sourceBody.parse(checked.body).data).toMatchObject({ lastCheckNote: 'Found 1 new job.', jobCount: 1 });
    expect(sourceBody.parse(checked.body).data.lastCheckedAt).not.toBeNull();
    const fromSource = jobPage.parse((await request(app).get(`/api/jobs?sourceId=${source.id}`).set(OWNER)).body).data.items;
    expect(fromSource.map((job) => job.post.chatName)).toEqual(['indeed.com']);
  });

  it('lets an agent disable a source but not delete it', async () => {
    const source = sourceBody.parse((await addSource()).body).data;

    const disabled = await request(app).patch(`/api/sources/${source.id}`).set(AGENT).send({ enabled: false });
    const deleted = await request(app).delete(`/api/sources/${source.id}`).set(AGENT);

    expect(sourceBody.parse(disabled.body).data.enabled).toBe(false);
    expect(deleted.status).toBe(403);
    expect(errorBody.parse(deleted.body)).toEqual({ message: 'Only the owner key can do this.', code: 'FORBIDDEN' });
    expect(await db.prisma.source.count()).toBe(1);
  });

  it('owner delete removes the source with 204 and keeps its jobs', async () => {
    const source = sourceBody.parse((await addSource()).body).data;
    const job = jobBody.parse((await request(app).post('/api/jobs').set(AGENT).send({ ...LISTING, sourceId: source.id })).body).data;

    const res = await request(app).delete(`/api/sources/${source.id}`).set(OWNER);

    expect(res.status).toBe(204);
    const kept = jobBody.parse((await request(app).get(`/api/jobs/${job.id}`).set(OWNER)).body).data;
    expect(kept).toMatchObject({ sourceId: null, post: { chatName: 'indeed.com', url: NORMALIZED_URL } });
  });

  it('returns 404 for a missing source', async () => {
    const res = await request(app).patch('/api/sources/missing').set(OWNER).send({ enabled: false });

    expect(res.status).toBe(404);
  });
});

describe('agent key limits', () => {
  it('refuses owner-only actions with 403 and still reads', async () => {
    const chat = await db.prisma.chat.findUniqueOrThrow({ where: { jid: GROUP } });

    const monitor = await request(app).patch(`/api/chats/${chat.id}`).set(AGENT).send({ monitored: false });
    const purge = await request(app).delete(`/api/chats/${chat.id}/messages?confirm=true`).set(AGENT);
    const logout = await request(app).post('/api/session/logout').set(AGENT).send({ confirm: 'LOGOUT' });
    const read = await request(app).get('/api/jobs').set(AGENT);

    expect([monitor.status, purge.status, logout.status]).toEqual([403, 403, 403]);
    expect(read.status).toBe(200);
    expect((await db.prisma.chat.findUniqueOrThrow({ where: { jid: GROUP } })).monitored).toBe(true);
  });

  it('rejects a wrong key with 401', async () => {
    const res = await request(app).get('/api/jobs').set({ Authorization: 'Bearer not-the-key' });

    expect(res.status).toBe(401);
  });
});

describe('claiming a job and saving over a draft', () => {
  const draftVersion = z.object({ data: z.object({ draft: z.object({ version: z.number() }) }) });
  const DRAFT = { channel: 'email', to: 'jobs@example.com', subject: 'Backend Engineer', text: 'Hello, I would like to apply for the Backend Engineer role.' };

  it('lets only one of two agents claim a new job', async () => {
    const job = jobBody.parse((await request(app).post('/api/jobs').set(AGENT).send(LISTING)).body).data;

    const claims = await Promise.all(
      [1, 2].map(() => request(app).patch(`/api/jobs/${job.id}`).set(AGENT).send({ status: 'shortlisted', ifStatus: 'new' })),
    );

    expect(claims.map((res) => res.status).sort()).toEqual([200, 409]);
    const refused = claims.find((res) => res.status === 409);
    const error = errorBody.parse(refused?.body);
    expect(error.code).toBe('CONFLICT');
    expect(error.message).toContain('"shortlisted" now');
  });

  it('does not let a late agent decision undo the owner marking it applied', async () => {
    const job = jobBody.parse((await request(app).post('/api/jobs').set(AGENT).send(LISTING)).body).data;
    expect((await request(app).patch(`/api/jobs/${job.id}`).set(OWNER).send({ status: 'applied' })).status).toBe(200);

    const late = await request(app).patch(`/api/jobs/${job.id}`).set(AGENT).send({ status: 'skipped', ifStatus: 'new', note: 'Not a fit' });

    expect(late.status).toBe(409);
    const stored = jobBody.parse((await request(app).get(`/api/jobs/${job.id}`).set(AGENT)).body).data;
    expect(stored.status).toBe('applied');
    expect(stored.note).not.toBe('Not a fit');
  });

  it('refuses a draft saved over one that changed since, and saves nothing', async () => {
    const job = jobBody.parse((await request(app).post('/api/jobs').set(AGENT).send(LISTING)).body).data;
    const first = await request(app).put(`/api/jobs/${job.id}/draft`).set(AGENT).send({ ...DRAFT, version: 0 });
    expect(first.status).toBe(200);
    const version = draftVersion.parse(first.body).data.draft.version;

    const second = await request(app).put(`/api/jobs/${job.id}/draft`).set(AGENT).send({ ...DRAFT, text: 'Another agent wrote this one.', version: 0 });
    expect(second.status).toBe(409);
    expect(errorBody.parse(second.body).code).toBe('CONFLICT');

    const current = await request(app).put(`/api/jobs/${job.id}/draft`).set(AGENT).send({ ...DRAFT, text: 'Hello again, with the details fixed.', version });
    expect(current.status).toBe(200);
    expect(draftVersion.parse(current.body).data.draft.version).toBe(version + 1);
  });
});
