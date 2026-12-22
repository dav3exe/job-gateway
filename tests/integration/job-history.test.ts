import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { GatewayEvents } from '../../src/lib/events.js';
import { mergeChats } from '../../src/models/chat.model.js';
import { createJobBodySchema } from '../../src/schemas/api.schema.js';
import { JobQueryService } from '../../src/services/job-query.service.js';
import { JobService } from '../../src/services/job.service.js';
import { RetentionService } from '../../src/services/retention.service.js';
import { WebsiteMerge } from '../../src/services/website-merge.service.js';
import type { SyncJob } from '../../src/schemas/sync.schema.js';
import { silentLogger } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const OWNER_KEY = 'owner-key-0123456789-0123456789-0123456789';
const AGENT_KEY = 'agent-key-0123456789-0123456789-0123456789';
const OWNER = { Authorization: `Bearer ${OWNER_KEY}` };
const AGENT = { Authorization: `Bearer ${AGENT_KEY}` };
const DAY = 86_400_000;
const POST = 'We are hiring a backend engineer, remote role. Apply with your CV at https://jobs.example.com/backend-1';

const jobBody = z.object({ data: z.object({ id: z.string(), status: z.string(), outcome: z.string().nullable(), outcomeAt: z.string().nullable() }) });
const historyBody = z.object({
  data: z.object({
    items: z.array(
      z.strictObject({ type: z.string(), from: z.string().nullable(), to: z.string().nullable(), by: z.string().nullable(), at: z.iso.datetime(), backfilled: z.boolean(), email: z.null() }),
    ),
  }),
});
const errorBody = z.object({ message: z.string(), code: z.string() });

let db: TestDb;
let app: Express;
let jobs: JobQueryService;

beforeEach(() => {
  db = createTestDb();
  jobs = new JobQueryService(db.prisma);
  app = createApp({
    prisma: db.prisma,
    whatsapp: { status: () => 'open', logout: () => Promise.resolve() },
    apiKey: OWNER_KEY,
    agentApiKey: AGENT_KEY,
    logger: silentLogger,
    mediaDir: join(tmpdir(), 'wag-history-media-unused'),
    events: new GatewayEvents(),
  });
});

afterEach(async () => {
  await db.cleanup();
});

const site = () => db.prisma.source.create({ data: { name: 'Site', url: 'https://site.example.com', createdBy: 'owner' } });

const report = (fields: Record<string, unknown> = {}) =>
  createJobBodySchema.parse({ url: 'https://lead.example.com/a', title: 'Backend engineer', description: 'A listing long enough to be kept.', ...fields });

async function addJob(fields: Record<string, unknown> = {}): Promise<string> {
  return (await jobs.create(report(fields), 'agent')).job.id;
}

async function addMessage(id: string, { jid = '934ac5b5@g.us', text = POST, sentAt = new Date() } = {}) {
  const chat = await db.prisma.chat.upsert({ where: { jid }, create: { jid, type: 'group', name: 'Jobs', monitored: true, role: 'job_source' }, update: {} });
  return db.prisma.message.create({ data: { id, chatId: chat.id, waMessageId: id, fromMe: false, type: 'text', text, sentAt, origin: 'live' } });
}

const patch = (id: string, body: object, key = OWNER) => request(app).patch(`/api/jobs/${id}`).set(key).send(body);
const setOutcome = (id: string, body: object, key = OWNER) => request(app).put(`/api/jobs/${id}/outcome`).set(key).send(body);
const steps = async (id: string) => historyBody.parse((await request(app).get(`/api/jobs/${id}/history`).set(AGENT)).body).data.items;
/** Each step as "type: from > to by whom". */
const told = async (id: string) => (await steps(id)).map(({ type, from, to, by }) => `${type}: ${from ?? '-'} > ${to ?? '-'} by ${by ?? '-'}`);

describe('each change to a job leaves one step', () => {
  it('records who found it and who decided, in order', async () => {
    const id = await addJob();
    await patch(id, { status: 'shortlisted' }, AGENT);
    await patch(id, { status: 'applied' });
    expect(await told(id)).toEqual(['found: - > new by agent', 'status: new > shortlisted by agent', 'status: shortlisted > applied by owner']);
  });

  it('leaves nothing for the same status again, or for a note', async () => {
    const id = await addJob();
    await patch(id, { status: 'applied' });
    await patch(id, { status: 'applied' });
    await patch(id, { note: 'Sent through their site' });
    expect(await steps(id)).toHaveLength(2);
  });

  it('a job reported as already applied to has both steps', async () => {
    const id = await addJob({ status: 'applied' });
    expect(await told(id)).toEqual(['found: - > new by agent', 'status: new > applied by agent']);
  });

  it('a job found in a chat remembers the chat, and its repost is found as a duplicate', async () => {
    const { chatId } = await addMessage('m1');
    await addMessage('m2');
    await new JobService(db.prisma, silentLogger).detectNew();
    const events = await db.prisma.jobEvent.findMany({ orderBy: { id: 'asc' } });
    expect(events).toMatchObject([
      { type: 'found', to: 'new', by: 'gateway', origin: 'chat', chatId },
      { type: 'found', to: 'duplicate', by: 'gateway', origin: 'chat', chatId },
    ]);
  });

  it('a message the agent lists, and a lead from one line of a digest, remember the chat too', async () => {
    const { chatId } = await addMessage('m1');
    await jobs.create(createJobBodySchema.parse({ messageId: 'm1', title: 'Backend engineer' }), 'agent');
    await jobs.create(report({ fromMessageId: 'm1', kind: 'opportunity', description: 'A new project with an unfinished team.' }), 'agent');
    expect(await db.prisma.jobEvent.findMany({ orderBy: { id: 'asc' } })).toMatchObject([
      { kind: 'job', chatId },
      { kind: 'opportunity', chatId },
    ]);
  });

  it('two changes at the same moment leave a history that ends at the status the job has', async () => {
    const id = await addJob();
    await Promise.all([jobs.update(id, { status: 'shortlisted' }, 'agent'), jobs.update(id, { status: 'skipped' }, 'owner')]);
    const { status } = await db.prisma.jobPost.findUniqueOrThrow({ where: { id } });
    const [found, first, second] = await db.prisma.jobEvent.findMany({ where: { jobId: id }, orderBy: { id: 'asc' } });
    expect([found?.to, first?.from]).toEqual(['new', 'new']);
    expect(second).toMatchObject({ from: first?.to, to: status });
  });

  it('answers 404 for a job that is not there', async () => {
    expect((await request(app).get('/api/jobs/nope/history').set(OWNER)).status).toBe(404);
  });
});

describe('how an application went', () => {
  it('is kept beside the status, with who recorded it and when the owner heard', async () => {
    const id = await addJob({ status: 'applied' });
    const at = new Date(Date.now() - DAY).toISOString();
    const res = await setOutcome(id, { outcome: 'interview', at }, AGENT);
    expect(res.status).toBe(200);
    expect(jobBody.parse(res.body).data).toMatchObject({ status: 'applied', outcome: 'interview', outcomeAt: at });
    expect(await db.prisma.jobEvent.findFirst({ where: { type: 'outcome' } })).toMatchObject({ from: null, to: 'interview', by: 'agent', at: new Date(at) });
  });

  it('moves on, and can be taken back', async () => {
    const id = await addJob({ status: 'applied' });
    for (const outcome of ['replied', 'offer', 'offer', null]) await setOutcome(id, { outcome });
    expect((await told(id)).slice(2)).toEqual(['outcome: - > replied by owner', 'outcome: replied > offer by owner', 'outcome: offer > - by owner']);
    expect(await jobs.get(id)).toMatchObject({ outcome: null, outcomeAt: null });
  });

  it('the same outcome with another date corrects the step instead of adding one', async () => {
    const id = await addJob({ status: 'applied' });
    await setOutcome(id, { outcome: 'interview' }, AGENT);
    const at = new Date(Date.now() - 3 * DAY).toISOString();
    expect(jobBody.parse((await setOutcome(id, { outcome: 'interview', at })).body).data.outcomeAt).toBe(at);
    expect((await db.prisma.jobEvent.findMany({ where: { type: 'outcome' } })).map((event) => [event.by, event.at.toISOString()])).toEqual([['agent', at]]);
  });

  it.each(['new', 'shortlisted', 'skipped'])('is refused with 409 while the job is %s', async (status) => {
    const id = await addJob({ status });
    const res = await setOutcome(id, { outcome: 'interview' });
    expect(res.status).toBe(409);
    expect(errorBody.parse(res.body).code).toBe('CONFLICT');
    expect((await jobs.get(id)).outcome).toBeNull();
  });

  it.each([{}, { outcome: 'hired' }, { outcome: 'offer', at: new Date(Date.now() + DAY).toISOString() }, { outcome: 'offer', at: 'yesterday' }, { outcome: 'offer', by: 'owner' }])(
    'refuses %j with 400',
    async (body) => {
      const id = await addJob({ status: 'applied' });
      expect((await setOutcome(id, body)).status).toBe(400);
    },
  );

  it('an opportunity records a reply as its status, and the rest as an outcome', async () => {
    const id = await addJob({ kind: 'opportunity', status: 'contacted' });
    expect((await setOutcome(id, { outcome: 'replied' })).status).toBe(400);
    expect((await setOutcome(id, { outcome: 'interview' })).status).toBe(200);
  });

  it('goes when the job goes back to before applying, and stays when it is skipped', async () => {
    const [undone, skipped] = [await addJob({ status: 'applied' }), await addJob({ status: 'applied', url: 'https://lead.example.com/b', description: 'Something else entirely, about gardening tools.' })];
    for (const id of [undone, skipped]) await setOutcome(id, { outcome: 'not_selected' });
    await patch(undone, { status: 'new' });
    await patch(skipped, { status: 'skipped' });
    expect((await jobs.get(undone)).outcome).toBeNull();
    expect((await told(undone)).at(-1)).toBe('outcome: not_selected > - by owner');
    expect((await jobs.get(skipped)).outcome).toBe('not_selected');
  });

  it('answers 404 for a job that is not there, and 401 without a key', async () => {
    expect((await setOutcome('nope', { outcome: 'offer' })).status).toBe(404);
    expect((await request(app).put('/api/jobs/nope/outcome').send({ outcome: 'offer' })).status).toBe(401);
  });
});

describe('the history outlives the job', () => {
  it('keeps where a skipped job came from after the clean-up, and none of its text', async () => {
    const { chatId } = await addMessage('m1', { sentAt: new Date(Date.now() - 100 * DAY) });
    await new JobService(db.prisma, silentLogger).detectNew();
    const { id } = await db.prisma.jobPost.findFirstOrThrow();
    await jobs.update(id, { status: 'skipped' }, 'agent');
    await new RetentionService(db.prisma, join(tmpdir(), 'wag-history-media-unused'), silentLogger).sweep(90);

    expect(await db.prisma.jobPost.count()).toBe(0);
    const events = await db.prisma.jobEvent.findMany({ orderBy: { id: 'asc' } });
    expect(events).toMatchObject([
      { jobId: null, type: 'found', chatId },
      { jobId: null, type: 'status', to: 'skipped', chatId },
    ]);
    expect(JSON.stringify(events)).not.toMatch(/backend|jobs\.example\.com/i);
  });

  it('follows a chat that turns out to be another one', async () => {
    const kept = await addMessage('m1');
    const dropped = await addMessage('m2', { jid: 'other@g.us', text: 'Hiring a nurse for a night shift role, full-time position in Toronto. Apply at https://care.example.com/7' });
    await new JobService(db.prisma, silentLogger).detectNew();
    await mergeChats(db.prisma, kept.chatId, dropped.chatId);
    expect((await db.prisma.jobEvent.findMany()).map((event) => event.chatId)).toEqual([kept.chatId, kept.chatId]);
  });
});

describe('jobs from before history was kept', () => {
  const fromAccount = (fields: Partial<SyncJob>): SyncJob => ({
    url: 'https://site.example.com/1',
    siteUrl: null,
    createdBy: 'agent',
    kind: 'job',
    contact: null,
    text: 'A listing',
    postedAt: null,
    status: 'applied',
    statusChangedAt: '2026-12-10T10:00:00.000Z',
    note: null,
    extracted: null,
    dedupeKey: 'k1',
    duplicateOfUrl: null,
    createdAt: '2026-12-09T10:00:00.000Z',
    draft: null,
    captures: [],
    ...fields,
  });
  const merge = (job: SyncJob) => new WebsiteMerge(db.prisma).all(() => Promise.resolve({ sites: [], instructions: [], jobs: [job], nextCursor: null }));

  it('one brought in from the account says its decision was worked out later', async () => {
    await merge(fromAccount({}));
    await merge(fromAccount({ status: 'skipped', statusChangedAt: '2026-12-11T10:00:00.000Z' }));
    const events = await db.prisma.jobEvent.findMany({ orderBy: { id: 'asc' } });
    expect(events).toMatchObject([
      { type: 'found', by: 'agent', at: new Date('2026-12-09T10:00:00.000Z'), backfilled: false },
      { type: 'status', from: 'new', to: 'applied', by: null, at: new Date('2026-12-10T10:00:00.000Z'), backfilled: true },
      { type: 'status', from: 'applied', to: 'skipped', by: null, at: new Date('2026-12-11T10:00:00.000Z'), backfilled: true },
    ]);
  });

  it('the migration gives each job here its start and its last decision', async () => {
    const { chatId } = await addMessage('m1');
    const { id: sourceId } = await site();
    const createdAt = new Date('2026-12-01T10:00:00.000Z');
    const statusChangedAt = new Date('2026-12-02T10:00:00.000Z');
    const rows = {
      waiting: { messageId: 'm1', origin: 'chat' },
      repost: { status: 'duplicate', origin: 'website', sourceId, createdBy: 'agent' },
      applied: { status: 'applied', statusChangedAt, origin: 'chat', originMessageId: 'm1', kind: 'opportunity', createdBy: 'agent' },
    };
    for (const [id, data] of Object.entries(rows)) await db.prisma.jobPost.create({ data: { id, dedupeKey: id, createdAt, ...data } });
    const sql = readFileSync('prisma/migrations/20261222210000_job_history/migration.sql', 'utf8').replace(/^--.*$/gm, '');
    for (const statement of sql.split(';').filter((part) => part.includes('INSERT INTO'))) await db.prisma.$executeRawUnsafe(statement);

    const of = (jobId: string) => db.prisma.jobEvent.findMany({ where: { jobId }, orderBy: { id: 'asc' } });
    expect(await of('waiting')).toMatchObject([{ type: 'found', to: 'new', by: 'gateway', at: createdAt, chatId, backfilled: false }]);
    expect(await of('repost')).toMatchObject([{ type: 'found', to: 'duplicate', by: 'agent', sourceId, chatId: null }]);
    expect(await of('applied')).toMatchObject([
      { type: 'found', to: 'new', kind: 'opportunity', chatId },
      { type: 'status', from: null, to: 'applied', by: null, at: statusChangedAt, backfilled: true },
    ]);
  });
});
