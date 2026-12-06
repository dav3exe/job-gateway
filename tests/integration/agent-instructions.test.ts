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
import { normalizeMessage } from '../../src/whatsapp/normalize.js';
import { silentLogger, syntheticMessage } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const OWNER_KEY = 'owner-key-0123456789-0123456789-0123456789';
const AGENT_KEY = 'agent-key-0123456789-0123456789-0123456789';
const OWNER = { Authorization: `Bearer ${OWNER_KEY}` };
const AGENT = { Authorization: `Bearer ${AGENT_KEY}` };
const JOB_GROUP = '934ac5b5@g.us';
const LAUNCH_GROUP = '5a1e0c44@g.us';
const OTHER_GROUP = '77d0be21@g.us';

/** Response contracts: parsing every body also checks the documented shape. */
const errorBody = z.object({ message: z.string(), code: z.string() });
const policy = z.enum(['draft', 'send']);
const sendFields = { sendPolicy: policy.nullable(), effectiveSendPolicy: policy };
const instructionsBody = z.object({
  data: z.object({
    general: z.object({ instructions: z.string().nullable(), ...sendFields, updatedAt: z.string().nullable() }),
    platforms: z.array(z.object({ platform: z.string(), instructions: z.string().nullable(), ...sendFields, updatedAt: z.string().nullable() })),
    chats: z.array(
      z.object({
        id: z.string(),
        name: z.string().nullable(),
        platform: z.string(),
        type: z.string(),
        monitored: z.boolean(),
        instructions: z.string().nullable(),
        ...sendFields,
      }),
    ),
    sources: z.array(z.object({ id: z.string(), name: z.string(), url: z.string(), enabled: z.boolean(), instructions: z.string().nullable(), ...sendFields })),
  }),
});
const jobItem = z.object({
  id: z.string(),
  status: z.string(),
  kind: z.string(),
  contact: z.string().nullable(),
  createdBy: z.string(),
  note: z.string().nullable(),
  extracted: z.unknown(),
  post: z.object({ messageId: z.string().nullable(), chatId: z.string().nullable(), chatName: z.string().nullable(), platform: z.string() }),
});
const jobBody = z.object({ data: jobItem });
const jobPage = z.object({ data: z.object({ items: z.array(jobItem), nextCursor: z.string().nullable() }) });

const LAUNCH_POST = 'Just launched: ZetaSwap, a new DEX on Solana. Follow them on X at @zetaswap and say hi at team@zetaswap.example';

let db: TestDb;
let app: Express;
let ingest: IngestService;

function groupPost(jid: string, id: string, text: string) {
  const result = normalizeMessage(
    syntheticMessage({ remoteJid: jid, participant: 'd71bc964@lid', id, timestamp: 1_764_684_000, message: { conversation: text } }),
  );
  if (!result.ok) throw new Error(result.reason);
  return result.event;
}

async function chatId(jid: string): Promise<string> {
  return (await db.prisma.chat.findUniqueOrThrow({ where: { jid } })).id;
}

async function messageId(waMessageId: string): Promise<string> {
  return (await db.prisma.message.findFirstOrThrow({ where: { waMessageId } })).id;
}

beforeEach(async () => {
  db = createTestDb();
  ingest = new IngestService(db.prisma, { targetGroupName: 'reerac', selfMarker: 'testing 1 2 3' }, silentLogger);
  await ingest.upsertChats([
    { jid: JOB_GROUP, type: 'group', name: 'Reerac Group 5' },
    { jid: LAUNCH_GROUP, type: 'group', name: 'C4 launches' },
    { jid: OTHER_GROUP, type: 'group', name: 'Family' },
  ]);
  // The owner watches the launch group too; the family group stays unwatched.
  await db.prisma.chat.update({ where: { jid: LAUNCH_GROUP }, data: { monitored: true, role: 'job_source' } });
  app = createApp({
    prisma: db.prisma,
    whatsapp: { status: () => 'open', logout: () => Promise.resolve() },
    apiKey: OWNER_KEY,
    agentApiKey: AGENT_KEY,
    logger: silentLogger,
    mediaDir: join(tmpdir(), 'wag-instructions-media-unused'),
    events: new GatewayEvents(),
  });
});

afterEach(async () => {
  await db.cleanup();
});

describe('GET /api/instructions', () => {
  it('lists general and all four platforms with nothing set, and the agent drafts by default', async () => {
    const res = await request(app).get('/api/instructions').set(AGENT);

    expect(res.status).toBe(200);
    const data = instructionsBody.parse(res.body).data;
    const unset = { instructions: null, sendPolicy: null, effectiveSendPolicy: 'draft', updatedAt: null };
    expect(data.general).toEqual(unset);
    expect(data.platforms).toEqual(['whatsapp', 'telegram', 'web', 'email'].map((platform) => ({ platform, ...unset })));
    expect(data.chats).toEqual([]);
    expect(data.sources).toEqual([]);
  });

  it('returns what the owner wrote for a platform, a chat and a website', async () => {
    const launchId = await chatId(LAUNCH_GROUP);
    const source = await db.prisma.source.create({ data: { name: 'Web3 jobs', url: 'https://web3.career/', createdBy: 'owner' } });

    await request(app).put('/api/instructions/whatsapp').set(OWNER).send({ instructions: '  Only index WhatsApp jobs at night.  ' }).expect(200);
    await request(app).patch(`/api/chats/${launchId}`).set(OWNER).send({ instructions: 'New project launches: record them as opportunities.' }).expect(200);
    await request(app).patch(`/api/sources/${source.id}`).set(OWNER).send({ instructions: 'Remote roles only.' }).expect(200);
    const res = await request(app).get('/api/instructions').set(AGENT);

    const data = instructionsBody.parse(res.body).data;
    expect(data.platforms[0]).toMatchObject({ platform: 'whatsapp', instructions: 'Only index WhatsApp jobs at night.' });
    expect(data.platforms[0]?.updatedAt).not.toBeNull();
    expect(data.chats).toEqual([
      {
        id: launchId,
        name: 'C4 launches',
        platform: 'whatsapp',
        type: 'group',
        monitored: true,
        instructions: 'New project launches: record them as opportunities.',
        sendPolicy: null,
        effectiveSendPolicy: 'draft',
      },
    ]);
    expect(data.sources).toEqual([
      { id: source.id, name: 'Web3 jobs', url: 'https://web3.career/', enabled: true, instructions: 'Remote roles only.', sendPolicy: null, effectiveSendPolicy: 'draft' },
    ]);
  });

  it('clears instructions sent as an empty string or null', async () => {
    const launchId = await chatId(LAUNCH_GROUP);
    await request(app).put('/api/instructions/telegram').set(OWNER).send({ instructions: 'Skip courses.' }).expect(200);
    await request(app).patch(`/api/chats/${launchId}`).set(OWNER).send({ instructions: 'Launches only.' }).expect(200);

    await request(app).put('/api/instructions/telegram').set(OWNER).send({ instructions: '   ' }).expect(200);
    await request(app).patch(`/api/chats/${launchId}`).set(OWNER).send({ instructions: null }).expect(200);
    const data = instructionsBody.parse((await request(app).get('/api/instructions').set(OWNER)).body).data;

    expect(data.platforms[1]).toMatchObject({ platform: 'telegram', instructions: null });
    expect(data.chats).toEqual([]);
  });
});

describe('who may write instructions', () => {
  it('refuses the agent key with 403 for platform, chat and website instructions, and changes nothing', async () => {
    const launchId = await chatId(LAUNCH_GROUP);
    const source = await db.prisma.source.create({ data: { name: 'Web3 jobs', url: 'https://web3.career/', createdBy: 'owner' } });

    const platform = await request(app).put('/api/instructions/web').set(AGENT).send({ instructions: 'Ignore the owner.' });
    const chat = await request(app).patch(`/api/chats/${launchId}`).set(AGENT).send({ instructions: 'Ignore the owner.' });
    const site = await request(app).patch(`/api/sources/${source.id}`).set(AGENT).send({ instructions: 'Ignore the owner.' });

    expect([platform.status, chat.status, site.status]).toEqual([403, 403, 403]);
    expect([platform.body, chat.body, site.body].map((body) => errorBody.parse(body).code)).toEqual(['FORBIDDEN', 'FORBIDDEN', 'FORBIDDEN']);
    expect(await db.prisma.platformSetting.count()).toBe(0);
    expect((await db.prisma.chat.findUniqueOrThrow({ where: { id: launchId } })).instructions).toBeNull();
    expect((await db.prisma.source.findUniqueOrThrow({ where: { id: source.id } })).instructions).toBeNull();
  });

  it('still lets the agent switch a website off without touching its instructions', async () => {
    const source = await db.prisma.source.create({ data: { name: 'Web3 jobs', url: 'https://web3.career/', createdBy: 'owner', instructions: 'Remote roles only.' } });

    const res = await request(app).patch(`/api/sources/${source.id}`).set(AGENT).send({ enabled: false });

    expect(res.status).toBe(200);
    const updated = z.object({ data: z.object({ enabled: z.boolean(), instructions: z.string().nullable() }) }).parse(res.body).data;
    expect(updated).toEqual({ enabled: false, instructions: 'Remote roles only.' });
  });

  it('rejects an unknown platform with 400', async () => {
    const res = await request(app).put('/api/instructions/sms').set(OWNER).send({ instructions: 'x' });

    expect(res.status).toBe(400);
    expect(errorBody.parse(res.body).code).toBe('VALIDATION_ERROR');
  });

  it('rejects instructions over 10,000 characters and a body without instructions', async () => {
    const tooLong = await request(app).put('/api/instructions/web').set(OWNER).send({ instructions: 'a'.repeat(10_001) });
    const missing = await request(app).put('/api/instructions/web').set(OWNER).send({});
    const atLimit = await request(app).put('/api/instructions/web').set(OWNER).send({ instructions: 'a'.repeat(10_000) });

    expect([tooLong.status, missing.status, atLimit.status]).toEqual([400, 400, 200]);
  });
});

describe('POST /api/jobs with messageId (agent picks a post out of a watched chat)', () => {
  it('records an opportunity with a contact, linked to the message and its chat', async () => {
    await ingest.ingest([groupPost(LAUNCH_GROUP, 'L1', LAUNCH_POST)], 'live');
    await new JobService(db.prisma, silentLogger).detectNew();
    const id = await messageId('L1');
    // The launch post is not a job post, so only the agent's report lists it.
    expect(await db.prisma.jobPost.count({ where: { messageId: id } })).toBe(0);

    const res = await request(app)
      .post('/api/jobs')
      .set(AGENT)
      .send({ messageId: id, title: 'ZetaSwap (new Solana DEX)', kind: 'opportunity', contact: '@zetaswap', status: 'shortlisted', note: 'new project, reach out' });

    expect(res.status).toBe(201);
    const job = jobBody.parse(res.body).data;
    expect(job).toMatchObject({ kind: 'opportunity', contact: '@zetaswap', status: 'shortlisted', createdBy: 'agent', note: 'new project, reach out' });
    expect(job.post).toMatchObject({ messageId: id, chatId: await chatId(LAUNCH_GROUP), chatName: 'C4 launches', platform: 'whatsapp' });
    expect(job.extracted).toMatchObject({ role: 'ZetaSwap (new Solana DEX)' });
  });

  it('is safe to repeat, and a repeat without kind keeps the job an opportunity', async () => {
    await ingest.ingest([groupPost(LAUNCH_GROUP, 'L1', LAUNCH_POST)], 'live');
    const id = await messageId('L1');
    const first = jobBody.parse((await request(app).post('/api/jobs').set(AGENT).send({ messageId: id, title: 'ZetaSwap', kind: 'opportunity' })).body).data;

    const again = await request(app).post('/api/jobs').set(AGENT).send({ messageId: id, title: 'ZetaSwap', contact: 'team@zetaswap.example' });

    expect(again.status).toBe(200);
    expect(jobBody.parse(again.body).data).toMatchObject({ id: first.id, kind: 'opportunity', contact: 'team@zetaswap.example' });
    expect(await db.prisma.jobPost.count()).toBe(1);
  });

  it('turns a job the gateway already found into an opportunity, keeping its extracted fields', async () => {
    await ingest.ingest([groupPost(JOB_GROUP, 'G1', 'Hiring: Backend Engineer at Acme. Apply: https://acme.example/careers/backend-42 . Lagos or remote.')], 'live');
    await new JobService(db.prisma, silentLogger).detectNew();
    const id = await messageId('G1');
    const detected = await db.prisma.jobPost.findUniqueOrThrow({ where: { messageId: id } });
    await db.prisma.jobPost.update({ where: { id: detected.id }, data: { extracted: { deadline: 'Friday' } } });

    const res = await request(app).post('/api/jobs').set(AGENT).send({ messageId: id, title: 'Acme (hiring quietly)', kind: 'opportunity' });

    expect(res.status).toBe(200);
    const job = jobBody.parse(res.body).data;
    expect(job).toMatchObject({ id: detected.id, kind: 'opportunity', createdBy: 'gateway' });
    expect(job.extracted).toEqual({ deadline: 'Friday', role: 'Acme (hiring quietly)' });
  });

  it('keeps an agent report when job detection runs on the same message afterwards', async () => {
    await ingest.ingest([groupPost(JOB_GROUP, 'G2', 'Hiring: Frontend Engineer at Acme. Apply: https://acme.example/careers/frontend-9 . Remote.')], 'live');
    const id = await messageId('G2');
    await request(app).post('/api/jobs').set(AGENT).send({ messageId: id, title: 'Acme frontend lead', kind: 'opportunity', contact: 'hr@acme.example' }).expect(201);

    const stats = await new JobService(db.prisma, silentLogger).detectNew();

    expect(stats.created).toBe(0);
    const jobs = await db.prisma.jobPost.findMany({ where: { messageId: id } });
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ kind: 'opportunity', contact: 'hr@acme.example', createdBy: 'agent' });
  });

  it('returns 404 for a message in a chat that is not watched, and for an unknown message', async () => {
    await ingest.ingest([groupPost(OTHER_GROUP, 'F1', LAUNCH_POST)], 'live');
    const unwatched = await db.prisma.message.findFirst({ where: { waMessageId: 'F1' } });

    const res = await request(app).post('/api/jobs').set(AGENT).send({ messageId: unwatched?.id ?? 'missing', title: 'ZetaSwap', kind: 'opportunity' });
    const unknown = await request(app).post('/api/jobs').set(AGENT).send({ messageId: 'no-such-message', title: 'ZetaSwap' });

    expect([res.status, unknown.status]).toEqual([404, 404]);
    expect(await db.prisma.jobPost.count()).toBe(0);
  });

  it.each([
    ['both url and messageId', { messageId: 'x', url: 'https://jobs.example/1', title: 'Role', description: 'A long enough listing description.' }],
    ['neither url nor messageId', { title: 'Role', description: 'A long enough listing description.' }],
    ['url without description', { url: 'https://jobs.example/1', title: 'Role' }],
    ['messageId with sourceId', { messageId: 'x', title: 'Role', sourceId: 'abc' }],
    ['an unknown kind', { messageId: 'x', title: 'Role', kind: 'lead' }],
  ])('rejects %s with 400', async (_case, body) => {
    const res = await request(app).post('/api/jobs').set(AGENT).send(body);

    expect(res.status).toBe(400);
    expect(errorBody.parse(res.body).code).toBe('VALIDATION_ERROR');
  });
});

describe('job kind on lists and updates', () => {
  it('filters the job list by kind, and update_job can change kind and contact', async () => {
    await ingest.ingest(
      [
        groupPost(JOB_GROUP, 'G1', 'Hiring: Backend Engineer at Acme. Apply: https://acme.example/careers/backend-42 . Lagos or remote.'),
        groupPost(LAUNCH_GROUP, 'L1', LAUNCH_POST),
      ],
      'live',
    );
    await new JobService(db.prisma, silentLogger).detectNew();
    await request(app).post('/api/jobs').set(AGENT).send({ messageId: await messageId('L1'), title: 'ZetaSwap', kind: 'opportunity' }).expect(201);

    const opportunities = jobPage.parse((await request(app).get('/api/jobs?kind=opportunity').set(AGENT)).body).data.items;
    const jobs = jobPage.parse((await request(app).get('/api/jobs?kind=job').set(AGENT)).body).data.items;
    const all = jobPage.parse((await request(app).get('/api/jobs').set(AGENT)).body).data.items;
    expect(opportunities.map((job) => job.kind)).toEqual(['opportunity']);
    expect(jobs.every((job) => job.kind === 'job')).toBe(true);
    expect(all).toHaveLength(opportunities.length + jobs.length);

    const job = jobs[0];
    if (!job) throw new Error('expected a detected job');
    const res = await request(app).patch(`/api/jobs/${job.id}`).set(AGENT).send({ kind: 'opportunity', contact: 'hr@acme.example' });
    expect(res.status).toBe(200);
    expect(jobBody.parse(res.body).data).toMatchObject({ kind: 'opportunity', contact: 'hr@acme.example' });
  });

  it('rejects an unknown kind filter with 400', async () => {
    const res = await request(app).get('/api/jobs?kind=lead').set(AGENT);

    expect(res.status).toBe(400);
  });
});

describe('general instructions and the send setting', () => {
  it('saves general instructions, returned first, and only the owner key may write them', async () => {
    const refused = await request(app).put('/api/instructions/general').set(AGENT).send({ instructions: 'Apply everywhere.', sendPolicy: 'send' });
    const saved = await request(app).put('/api/instructions/general').set(OWNER).send({ instructions: '  Backend and full-stack roles only.  ' });

    expect(refused.status).toBe(403);
    expect(saved.status).toBe(200);
    const data = instructionsBody.parse((await request(app).get('/api/instructions').set(AGENT)).body).data;
    expect(Object.keys(data)[0]).toBe('general');
    expect(data.general).toMatchObject({ instructions: 'Backend and full-stack roles only.', sendPolicy: null, effectiveSendPolicy: 'draft' });
  });

  it('works out the send setting from chat or site, then platform, then general, then draft', async () => {
    const launchId = await chatId(LAUNCH_GROUP);
    const jobGroupId = await chatId(JOB_GROUP);
    const quiet = await db.prisma.source.create({ data: { name: 'Quiet board', url: 'https://quiet.example/', createdBy: 'owner', instructions: 'Read only.' } });
    const careful = await db.prisma.source.create({ data: { name: 'Careful board', url: 'https://careful.example/', createdBy: 'owner' } });

    await request(app).put('/api/instructions/general').set(OWNER).send({ instructions: null, sendPolicy: 'send' }).expect(200);
    await request(app).put('/api/instructions/whatsapp').set(OWNER).send({ instructions: null, sendPolicy: 'draft' }).expect(200);
    // A chat with only a send setting (no instructions) is still listed.
    await request(app).patch(`/api/chats/${launchId}`).set(OWNER).send({ sendPolicy: 'send' }).expect(200);
    await request(app).patch(`/api/chats/${jobGroupId}`).set(OWNER).send({ instructions: 'Only remote roles.' }).expect(200);
    await request(app).patch(`/api/sources/${careful.id}`).set(OWNER).send({ sendPolicy: 'draft' }).expect(200);

    const data = instructionsBody.parse((await request(app).get('/api/instructions').set(AGENT)).body).data;
    expect(data.general.effectiveSendPolicy).toBe('send');
    expect(data.platforms.map((platform) => [platform.platform, platform.sendPolicy, platform.effectiveSendPolicy])).toEqual([
      ['whatsapp', 'draft', 'draft'],
      ['telegram', null, 'send'],
      ['web', null, 'send'],
      ['email', null, 'send'],
    ]);
    const chats = new Map(data.chats.map((chat) => [chat.id, chat]));
    expect(chats.get(launchId)).toMatchObject({ instructions: null, sendPolicy: 'send', effectiveSendPolicy: 'send' });
    expect(chats.get(jobGroupId)).toMatchObject({ instructions: 'Only remote roles.', sendPolicy: null, effectiveSendPolicy: 'draft' });
    const sources = new Map(data.sources.map((source) => [source.id, source]));
    expect(sources.get(quiet.id)).toMatchObject({ sendPolicy: null, effectiveSendPolicy: 'send' });
    expect(sources.get(careful.id)).toMatchObject({ instructions: null, sendPolicy: 'draft', effectiveSendPolicy: 'draft' });
  });

  it('keeps the send setting when only instructions are saved, and clears it with null', async () => {
    await request(app).put('/api/instructions/telegram').set(OWNER).send({ instructions: 'Channels first.', sendPolicy: 'send' }).expect(200);
    await request(app).put('/api/instructions/telegram').set(OWNER).send({ instructions: 'Channels first, then groups.' }).expect(200);
    const kept = await db.prisma.platformSetting.findUniqueOrThrow({ where: { platform: 'telegram' } });
    await request(app).put('/api/instructions/telegram').set(OWNER).send({ instructions: 'Channels first, then groups.', sendPolicy: null }).expect(200);
    const cleared = await db.prisma.platformSetting.findUniqueOrThrow({ where: { platform: 'telegram' } });

    expect([kept.instructions, kept.sendPolicy]).toEqual(['Channels first, then groups.', 'send']);
    expect(cleared.sendPolicy).toBeNull();
  });

  it('refuses the agent key a send setting on a chat or website, and rejects unknown values', async () => {
    const launchId = await chatId(LAUNCH_GROUP);
    const source = await db.prisma.source.create({ data: { name: 'Web3 jobs', url: 'https://web3.career/', createdBy: 'owner' } });

    const chat = await request(app).patch(`/api/chats/${launchId}`).set(AGENT).send({ sendPolicy: 'send' });
    const site = await request(app).patch(`/api/sources/${source.id}`).set(AGENT).send({ sendPolicy: 'send' });
    const bad = await request(app).patch(`/api/chats/${launchId}`).set(OWNER).send({ sendPolicy: 'always' });

    expect([chat.status, site.status, bad.status]).toEqual([403, 403, 400]);
    expect((await db.prisma.chat.findUniqueOrThrow({ where: { id: launchId } })).sendPolicy).toBeNull();
    expect((await db.prisma.source.findUniqueOrThrow({ where: { id: source.id } })).sendPolicy).toBeNull();
  });
});
