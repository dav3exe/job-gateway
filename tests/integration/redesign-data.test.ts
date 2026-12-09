import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { encrypt } from '../../src/lib/crypto.js';
import { GatewayEvents } from '../../src/lib/events.js';
import { createJobBodySchema } from '../../src/schemas/api.schema.js';
import { matchedWordOf } from '../../src/services/chat.service.js';
import { EmailAccountService } from '../../src/services/email-account.service.js';
import { IngestService } from '../../src/services/ingest.service.js';
import { JobService } from '../../src/services/job.service.js';
import { JobQueryService } from '../../src/services/job-query.service.js';
import { normalizeMessage } from '../../src/whatsapp/normalize.js';
import { silentLogger, syntheticMessage } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const OWNER_KEY = 'owner-key-0123456789-0123456789-0123456789';
const AGENT_KEY = 'agent-key-0123456789-0123456789-0123456789';
const OWNER = { Authorization: `Bearer ${OWNER_KEY}` };
const AGENT = { Authorization: `Bearer ${AGENT_KEY}` };
const KEY = Buffer.alloc(32, 7);
const JOB_GROUP = '5a1e0c44@g.us';
const QUIET_GROUP = '77d0be21@g.us';
/** Synthetic times (Unix seconds), one hour apart. */
const T1 = 1_764_684_000;
const T2 = T1 + 3600;

/** Response contracts: parsing every body also checks the documented shape. */
const errorBody = z.object({ message: z.string(), code: z.string() });
const chat = z.object({
  id: z.string(),
  name: z.string().nullable(),
  monitored: z.boolean(),
  messageCount: z.number(),
  lastMessage: z
    .strictObject({
      id: z.string(),
      type: z.string(),
      preview: z.string().nullable(),
      sentAt: z.string(),
      fromMe: z.boolean(),
      isForwarded: z.boolean(),
    })
    .nullable(),
  lastMessageAt: z.string().nullable(),
  jobCount: z.number(),
  week: z.strictObject({ jobs: z.number(), leads: z.number() }),
  matchedWord: z.string().optional(),
});
const chatPage = z.object({ data: z.object({ items: z.array(chat), nextCursor: z.string().nullable(), total: z.number() }) });
const message = z.object({
  id: z.string(),
  type: z.string(),
  media: z.unknown(),
  job: z.strictObject({ id: z.string(), title: z.string().nullable(), status: z.string() }).nullable(),
});
const messagePage = z.object({ data: z.object({ items: z.array(message) }) });
const job = z.object({
  id: z.string(),
  effectiveSendPolicy: z.enum(['draft', 'send']),
  post: z.object({ platform: z.string(), inboxId: z.string().nullable() }),
});
const inbox = z.object({
  id: z.string(),
  instructions: z.string().nullable(),
  sendPolicy: z.enum(['draft', 'send']).nullable(),
  effectiveSendPolicy: z.enum(['draft', 'send']),
  jobCount: z.number(),
});
const instructionsBody = z.object({
  data: z.object({
    inboxes: z.array(z.strictObject({ id: z.string(), instructions: z.string().nullable(), sendPolicy: z.enum(['draft', 'send']).nullable(), effectiveSendPolicy: z.enum(['draft', 'send']) })),
  }),
});
const summaryBody = z.object({
  data: z.object({
    new: z.number(),
    since: z.strictObject({ at: z.string(), created: z.number(), decided: z.strictObject({ shortlisted: z.number(), applied: z.number(), skipped: z.number() }) }).optional(),
  }),
});

let db: TestDb;
let app: Express;
let jobs: JobQueryService;

/** Stores a synthetic WhatsApp message as the gateway would, live. */
async function post(jid: string, id: string, content: NonNullable<Parameters<typeof syntheticMessage>[0]['message']>, timestamp = T1): Promise<string> {
  const ingest = new IngestService(db.prisma, { targetGroupName: '', selfMarker: 'testing 1 2 3' }, silentLogger);
  const result = normalizeMessage(syntheticMessage({ remoteJid: jid, participant: 'd71bc964@lid', id, timestamp, message: content }));
  if (!result.ok) throw new Error(result.reason);
  await ingest.ingest([result.event], 'live');
  return (await db.prisma.message.findFirstOrThrow({ where: { waMessageId: id } })).id;
}

/** Runs the gateway's job detection over the stored messages, as its background processing does. */
async function detectJobs(): Promise<void> {
  await new JobService(db.prisma, silentLogger).detectNew();
}

async function chatIdOf(jid: string): Promise<string> {
  return (await db.prisma.chat.findUniqueOrThrow({ where: { jid } })).id;
}

async function listChats(query: string) {
  const res = await request(app).get(`/api/chats${query}`).set(AGENT);
  expect(res.status).toBe(200);
  return chatPage.parse(res.body).data;
}

/** An inbox row added straight to the database (the inbox routes are tested in email-accounts.test.ts). */
async function addInbox(address: string): Promise<string> {
  const row = await db.prisma.emailAccount.create({ data: { address, password: encrypt('not-a-real-password-1', KEY), senders: 'jobalerts-noreply@linkedin.com' } });
  return row.id;
}

/** A job as the alert email reader records it: by the gateway, with the inbox it came from. */
async function emailJob(url: string, emailAccountId?: string) {
  const body = createJobBodySchema.parse({ url, title: 'Backend Developer', description: `Backend Developer at Acme. ${url}` });
  return (await jobs.create(body, 'gateway', emailAccountId ? { emailAccountId } : {})).job;
}

beforeEach(async () => {
  db = createTestDb();
  const ingest = new IngestService(db.prisma, { targetGroupName: '', selfMarker: 'testing 1 2 3' }, silentLogger);
  await ingest.upsertChats([
    { jid: JOB_GROUP, type: 'group', name: 'Lagos Tech Jobs' },
    { jid: QUIET_GROUP, type: 'group', name: 'Family' },
  ]);
  await db.prisma.chat.update({ where: { jid: JOB_GROUP }, data: { monitored: true, role: 'job_source' } });
  const events = new GatewayEvents();
  jobs = new JobQueryService(db.prisma, events);
  app = createApp({
    prisma: db.prisma,
    whatsapp: { status: () => 'open', logout: () => Promise.resolve() },
    apiKey: OWNER_KEY,
    agentApiKey: AGENT_KEY,
    logger: silentLogger,
    mediaDir: join(tmpdir(), 'wag-redesign-media-unused'),
    events,
    emailAccounts: new EmailAccountService(db.prisma, { encryptionKey: KEY, defaultSenders: ['jobalerts-noreply@linkedin.com'] }),
  });
});

afterEach(async () => {
  await db.cleanup();
});

describe('chat list for Messages and Sources', () => {
  it('gives a watched chat its newest message as a preview, with time, sender side and forwarded flag', async () => {
    await post(JOB_GROUP, 'OLD1', { conversation: 'Morning all' }, T1);
    const newest = await post(JOB_GROUP, 'NEW1', { conversation: `Frontend Engineer at Northwind. ${'Remote, React, TypeScript. '.repeat(10)}` }, T2);

    const [item] = (await listChats('?monitored=true')).items;

    expect(item?.lastMessage).toMatchObject({ id: newest, type: 'text', sentAt: new Date(T2 * 1000).toISOString(), fromMe: false, isForwarded: false });
    expect(item?.lastMessage?.preview).toHaveLength(120);
    expect(item?.lastMessage?.preview?.endsWith('…')).toBe(true);
    expect(item?.lastMessageAt).toBe(new Date(T2 * 1000).toISOString());
  });

  it('does not move the newest message time back when an older message arrives later', async () => {
    await post(JOB_GROUP, 'NEW1', { conversation: 'Newer' }, T2);
    await post(JOB_GROUP, 'OLD1', { conversation: 'Older, caught up later' }, T1);

    const [item] = (await listChats('?monitored=true')).items;

    expect(item?.lastMessage?.preview).toBe('Newer');
    expect(item?.lastMessageAt).toBe(new Date(T2 * 1000).toISOString());
  });

  it('has no last message for an unwatched chat, and resets it when a chat\'s messages are deleted', async () => {
    await post(JOB_GROUP, 'MSG1', { conversation: 'Hello' });
    const id = await chatIdOf(JOB_GROUP);

    const quiet = (await listChats('?monitored=false')).items[0];
    expect(quiet).toMatchObject({ name: 'Family', lastMessage: null, lastMessageAt: null, jobCount: 0, week: { jobs: 0, leads: 0 } });

    const purge = await request(app).delete(`/api/chats/${id}/messages?confirm=true`).set(OWNER);
    expect(purge.status).toBe(200);
    const res = await request(app).get(`/api/chats/${id}`).set(AGENT);
    expect(z.object({ data: chat }).parse(res.body).data).toMatchObject({ lastMessage: null, lastMessageAt: null });
  });

  it('counts jobs and digest leads found in the chat, all time and posted in the last 7 days, without duplicates', async () => {
    const posting = 'We are hiring a Backend Developer. Apply: https://acme.example/jobs/1';
    const today = Math.floor(Date.now() / 1000) - 3600;
    await post(JOB_GROUP, 'JOB1', { conversation: posting }, today);
    await post(JOB_GROUP, 'JOB2', { conversation: posting }, today);
    const digest = await post(JOB_GROUP, 'DIGEST1', { conversation: 'Daily digest. New Projects: ZetaSwap | Solana | DEX.' }, today);
    await detectJobs();
    const lead = await request(app).post('/api/jobs').set(AGENT).send({
      url: 'https://zetaswap.example/',
      fromMessageId: digest,
      title: 'ZetaSwap',
      description: 'ZetaSwap | Solana | DEX.',
      kind: 'opportunity',
      contact: '@zetaswap',
    });
    expect(lead.status).toBe(201);
    // One job (its repost is a duplicate), plus the lead picked out of the digest.
    expect(await db.prisma.jobPost.count({ where: { status: 'duplicate' } })).toBe(1);

    const [item] = (await listChats('?monitored=true')).items;

    expect(item).toMatchObject({ jobCount: 2, week: { jobs: 1, leads: 1 } });
  });

  it('counts the week by when the post was sent, so a post caught up from history today is not counted as this week', async () => {
    const eightDaysAgo = Math.floor((Date.now() - 8 * 86_400_000) / 1000);
    await post(JOB_GROUP, 'JOB1', { conversation: 'We are hiring a Backend Developer. Apply: https://acme.example/jobs/1' }, eightDaysAgo);
    // Found just now, as when a chat's older messages are caught up.
    await detectJobs();

    const [item] = (await listChats('?monitored=true')).items;

    expect(item).toMatchObject({ jobCount: 1, week: { jobs: 0, leads: 0 } });
  });

  it('sorts by newest message with sort=recent, chats with none last, and pages through all of them', async () => {
    await db.prisma.chat.create({ data: { jid: 'aa11bb22@g.us', type: 'group', name: 'Design Circle', monitored: true } });
    await post('aa11bb22@g.us', 'D1', { conversation: 'Newest' }, T2);
    await post(JOB_GROUP, 'J1', { conversation: 'Older' }, T1);

    const first = await listChats('?sort=recent&limit=2');
    expect(first.items.map((item) => item.name)).toEqual(['Design Circle', 'Lagos Tech Jobs']);
    expect(first.total).toBe(3);
    expect(first.nextCursor).not.toBeNull();
    const second = await listChats(`?sort=recent&limit=2&cursor=${first.nextCursor ?? ''}`);
    expect(second.items.map((item) => item.name)).toEqual(['Family']);
    expect(second.nextCursor).toBeNull();
  });

  it('takes several types at once and counts the total across pages', async () => {
    await db.prisma.chat.create({ data: { jid: '120363000000000001@newsletter', type: 'channel', name: 'Remote Jobs Africa' } });
    await db.prisma.chat.create({ data: { jid: 'c0ffee12@lid', type: 'individual', name: 'Ada' } });

    const groupsAndChannels = await listChats('?type=group,channel&limit=1');

    expect(groupsAndChannels.total).toBe(3);
    expect(groupsAndChannels.items).toHaveLength(1);
    const bad = await request(app).get('/api/chats?type=group,club').set(AGENT);
    expect(bad.status).toBe(400);
    expect(errorBody.parse(bad.body).code).toBe('VALIDATION_ERROR');
  });

  it('suggests unwatched chats whose names mention jobs, with the word that matched', async () => {
    await db.prisma.chat.create({ data: { jid: 'b1@g.us', type: 'group', name: 'UI/UX Talent Pool' } });
    await db.prisma.chat.create({ data: { jid: 'b2@g.us', type: 'group', name: 'Frontend HIRING NG' } });

    const suggested = await listChats('?suggested=true');

    // Lagos Tech Jobs is watched already and Family mentions nothing, so neither is suggested.
    expect(suggested.items.map((item) => [item.name, item.matchedWord])).toEqual([
      ['Frontend HIRING NG', 'hiring'],
      ['UI/UX Talent Pool', 'talent'],
    ]);
    expect(suggested.total).toBe(2);
    expect((await listChats('?monitored=true')).items[0]?.matchedWord).toBeUndefined();
  });

  it('finds the whole word around a suggestion stem', () => {
    expect(matchedWordOf('Remote Jobs Africa')).toBe('jobs');
    expect(matchedWordOf('Careers & Vacancies')).toBe('careers');
    expect(matchedWordOf('Recruitment hub')).toBe('recruitment');
    expect(matchedWordOf('Family')).toBeUndefined();
    expect(matchedWordOf(null)).toBeUndefined();
  });
});

describe('messages for the conversation view', () => {
  it('says which job a message became, with its title and status', async () => {
    await post(JOB_GROUP, 'JOB1', { conversation: 'We are hiring a Backend Developer. Apply: https://acme.example/jobs/1' });
    await post(JOB_GROUP, 'CHAT1', { conversation: 'Thanks everyone' }, T2);
    await detectJobs();
    const stored = await db.prisma.jobPost.findFirstOrThrow();
    await db.prisma.jobPost.update({ where: { id: stored.id }, data: { extracted: { role: 'Backend Developer' } } });

    const res = await request(app).get(`/api/chats/${await chatIdOf(JOB_GROUP)}/messages`).set(AGENT);

    const items = messagePage.parse(res.body).data.items;
    expect(items.map((item) => item.job)).toEqual([null, { id: stored.id, title: 'Backend Developer', status: 'new' }]);
  });

  it('gives a voice note its length, and null for one stored without it', async () => {
    await post(JOB_GROUP, 'VOICE1', { audioMessage: { mimetype: 'audio/ogg; codecs=opus', seconds: 42, ptt: true } }, T1);
    await post(JOB_GROUP, 'VOICE2', { audioMessage: { mimetype: 'audio/ogg; codecs=opus', ptt: true } }, T2);

    const res = await request(app).get(`/api/chats/${await chatIdOf(JOB_GROUP)}/messages?type=audio`).set(AGENT);

    const items = messagePage.parse(res.body).data.items;
    expect(items.map((item) => (item.media as { seconds: number | null }).seconds)).toEqual([null, 42]);
  });
});

describe('alert inboxes: instructions, sending and their jobs', () => {
  it('records the inbox an email job came from, and its Sending choice decides the job\'s', async () => {
    const inboxId = await addInbox('tolu.jobs@example.com');
    const before = job.parse(await emailJob('https://www.linkedin.com/jobs/view/1001', inboxId));
    expect(before).toMatchObject({ effectiveSendPolicy: 'draft', post: { platform: 'email', inboxId } });

    const res = await request(app).patch(`/api/email-accounts/${inboxId}`).set(OWNER).send({ instructions: 'Only remote roles.', sendPolicy: 'send' });

    expect(res.status).toBe(200);
    expect(z.object({ data: inbox }).parse(res.body).data).toMatchObject({ instructions: 'Only remote roles.', sendPolicy: 'send', effectiveSendPolicy: 'send', jobCount: 1 });
    const after = z.object({ data: job }).parse((await request(app).get(`/api/jobs/${before.id}`).set(AGENT)).body).data;
    expect(after.effectiveSendPolicy).toBe('send');
  });

  it('lets an email job without an inbox follow the Alert emails setting', async () => {
    const put = await request(app).put('/api/instructions/email').set(OWNER).send({ instructions: null, sendPolicy: 'send' });
    expect(put.status).toBe(200);

    const old = job.parse(await emailJob('https://www.linkedin.com/jobs/view/1002'));

    expect(old).toMatchObject({ effectiveSendPolicy: 'send', post: { platform: 'email', inboxId: null } });
  });

  it('gives agents an inbox\'s instructions without its address, and refuses them the change', async () => {
    const inboxId = await addInbox('tolu.private@example.com');
    await request(app).patch(`/api/email-accounts/${inboxId}`).set(OWNER).send({ instructions: 'Skip sales roles.' });

    const res = await request(app).get('/api/instructions').set(AGENT);

    expect(res.status).toBe(200);
    expect(instructionsBody.parse(res.body).data.inboxes).toEqual([{ id: inboxId, instructions: 'Skip sales roles.', sendPolicy: null, effectiveSendPolicy: 'draft' }]);
    expect(JSON.stringify(res.body)).not.toContain('tolu.private');
    const refused = await request(app).patch(`/api/email-accounts/${inboxId}`).set(AGENT).send({ sendPolicy: 'send' });
    expect(refused.status).toBe(403);
  });

  it('keeps an inbox\'s jobs when the inbox is removed', async () => {
    const inboxId = await addInbox('tolu.jobs@example.com');
    const found = job.parse(await emailJob('https://www.linkedin.com/jobs/view/1003', inboxId));

    expect((await request(app).delete(`/api/email-accounts/${inboxId}`).set(OWNER)).status).toBe(204);

    const kept = z.object({ data: job }).parse((await request(app).get(`/api/jobs/${found.id}`).set(AGENT)).body).data;
    expect(kept.post.inboxId).toBeNull();
  });
});

describe('summary since a time, for Home', () => {
  it('counts jobs found and decided after the time, by their current status', async () => {
    // Three different posts, so none is taken for a repost of another.
    await post(JOB_GROUP, 'J1', { conversation: 'Acme is hiring a Backend Developer in Lagos. Apply: https://acme.example/jobs/1' });
    await post(JOB_GROUP, 'J2', { conversation: 'Northwind Labs needs a remote Product Designer, Figma required. Apply: careers@northwind.example' });
    await post(JOB_GROUP, 'J3', { conversation: 'Vacancy: Data Analyst at Sable Health, SQL and Python. Send CV to hr@sable.example' });
    await detectJobs();
    expect(await db.prisma.jobPost.count({ where: { status: 'new' } })).toBe(3);
    const [first, second] = await db.prisma.jobPost.findMany({ orderBy: { createdAt: 'asc' } });
    if (!first || !second) throw new Error('jobs missing');
    const since = new Date(Date.now() - 60_000);
    await db.prisma.jobPost.update({ where: { id: first.id }, data: { createdAt: new Date(Date.now() - 3_600_000) } });
    await request(app).patch(`/api/jobs/${first.id}`).set(AGENT).send({ status: 'shortlisted' });
    await request(app).patch(`/api/jobs/${first.id}`).set(AGENT).send({ status: 'applied' });
    await request(app).patch(`/api/jobs/${second.id}`).set(AGENT).send({ status: 'skipped' });

    const res = await request(app).get(`/api/jobs/summary?since=${encodeURIComponent(since.toISOString())}`).set(AGENT);

    expect(res.status).toBe(200);
    expect(summaryBody.parse(res.body).data.since).toEqual({ at: since.toISOString(), created: 2, decided: { shortlisted: 0, applied: 1, skipped: 1 } });
  });

  it('leaves since out without the parameter, and refuses a time that is not ISO 8601', async () => {
    const plain = await request(app).get('/api/jobs/summary').set(AGENT);
    expect(summaryBody.parse(plain.body).data.since).toBeUndefined();

    const bad = await request(app).get('/api/jobs/summary?since=yesterday').set(AGENT);
    expect(bad.status).toBe(400);
    expect(errorBody.parse(bad.body).code).toBe('VALIDATION_ERROR');
  });
});
