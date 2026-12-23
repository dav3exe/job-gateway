import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { GatewayEvents } from '../../src/lib/events.js';
import { IngestService } from '../../src/services/ingest.service.js';
import type { ConnectionStatus } from '../../src/whatsapp/whatsapp-adapter.js';
import { normalizeMessage } from '../../src/whatsapp/normalize.js';
import { silentLogger, syntheticMessage } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const OWNER_KEY = 'owner-key-0123456789-0123456789-0123456789';
const AGENT_KEY = 'agent-key-0123456789-0123456789-0123456789';
const OWNER = { Authorization: `Bearer ${OWNER_KEY}` };
const AGENT = { Authorization: `Bearer ${AGENT_KEY}` };
const JOB_GROUP = '5a1e0c44@g.us';
const QUIET_GROUP = '77d0be21@g.us';

const errorBody = z.object({ message: z.string(), code: z.string() });
const step = z.object({ id: z.string(), state: z.enum(['done', 'needs_you', 'waiting', 'optional']), required: z.boolean(), detail: z.string() });
const onboardingBody = z.object({
  data: z.object({
    steps: z.array(step),
    done: z.number(),
    required: z.number(),
    firstJob: z.boolean(),
    complete: z.boolean(),
    quietChats: z.array(z.object({ id: z.string(), name: z.string() })),
  }),
});
const linkCodeBody = z.object({ data: z.object({ status: z.string(), svg: z.string().nullable(), issuedAt: z.string().nullable() }) });

let db: TestDb;
let app: Express;
/** What the fake WhatsApp link reports; tests change it. */
let link: { status: ConnectionStatus; code: { code: string; issuedAt: Date } | null };

function build(): Express {
  return createApp({
    prisma: db.prisma,
    whatsapp: { status: () => link.status, logout: () => Promise.resolve(), pendingLinkCode: () => link.code },
    apiKey: OWNER_KEY,
    agentApiKey: AGENT_KEY,
    logger: silentLogger,
    mediaDir: join(tmpdir(), 'wag-onboarding-media-unused'),
    events: new GatewayEvents(),
  });
}

async function onboarding() {
  const res = await request(app).get('/api/onboarding').set(OWNER);
  expect(res.status).toBe(200);
  const body = onboardingBody.parse(res.body).data;
  return { ...body, byId: Object.fromEntries(body.steps.map((item) => [item.id, item])) };
}

beforeEach(() => {
  db = createTestDb();
  link = { status: 'connecting', code: { code: '2@ref,noise,identity,adv', issuedAt: new Date('2026-12-08T19:00:00Z') } };
  app = build();
});

afterEach(async () => {
  await db.cleanup();
});

describe('GET /api/session/link-code', () => {
  it('gives the owner the waiting QR code as SVG, and is never cached', async () => {
    const res = await request(app).get('/api/session/link-code').set(OWNER);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = linkCodeBody.parse(res.body).data;
    expect(body.status).toBe('connecting');
    expect(body.svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 \d+ \d+"/);
    expect(body.svg).toContain('<path d="M');
    expect(body.issuedAt).toBe('2026-12-08T19:00:00.000Z');
  });

  it('is refused for the agent key', async () => {
    const res = await request(app).get('/api/session/link-code').set(AGENT);
    expect(res.status).toBe(403);
    expect(errorBody.parse(res.body).code).toBe('FORBIDDEN');
  });

  it('has no code once WhatsApp is linked', async () => {
    link = { status: 'open', code: null };
    const res = await request(app).get('/api/session/link-code').set(OWNER);
    expect(linkCodeBody.parse(res.body).data).toEqual({ status: 'open', svg: null, issuedAt: null });
  });
});

describe('GET /api/onboarding', () => {
  it('is open to the agent key, so the agent can guide the owner through setup', async () => {
    const res = await request(app).get('/api/onboarding').set(AGENT);
    expect(res.status).toBe(200);
    expect(onboardingBody.parse(res.body).data.steps.map((step) => step.id)).toEqual(['whatsapp', 'chats', 'inboxes', 'sites', 'instructions', 'agent', 'profile']);
  });

  it('starts with every required step to do and nothing complete', async () => {
    const status = await onboarding();
    expect(status.steps.map((item) => item.id)).toEqual(['whatsapp', 'chats', 'inboxes', 'sites', 'instructions', 'agent', 'profile']);
    expect(status.byId.whatsapp?.state).toBe('needs_you');
    expect(status.byId.chats?.state).toBe('needs_you');
    expect(status.byId.inboxes).toMatchObject({ state: 'optional', required: false });
    expect(status.byId.sites).toMatchObject({ state: 'optional', required: false });
    expect(status.byId.instructions?.state).toBe('needs_you');
    expect(status.byId.agent?.state).toBe('waiting');
    expect(status).toMatchObject({ done: 0, required: 5, firstJob: false, complete: false, quietChats: [] });
  });

  it('marks a watched group with no message as waiting, then done once a message is stored', async () => {
    link = { status: 'open', code: null };
    const ingest = new IngestService(db.prisma, { targetGroupName: 'reerac', selfMarker: 'testing 1 2 3' }, silentLogger);
    await ingest.upsertChats([
      { jid: JOB_GROUP, type: 'group', name: 'Dev jobs' },
      { jid: QUIET_GROUP, type: 'group', name: 'Quiet jobs' },
    ]);
    await db.prisma.chat.updateMany({ where: { jid: { in: [JOB_GROUP, QUIET_GROUP] } }, data: { monitored: true, role: 'job_source' } });

    let status = await onboarding();
    expect(status.byId.whatsapp?.state).toBe('done');
    expect(status.byId.chats?.state).toBe('waiting');
    expect(status.quietChats.map((chat) => chat.name).sort()).toEqual(['Dev jobs', 'Quiet jobs']);

    const result = normalizeMessage(
      syntheticMessage({ remoteJid: JOB_GROUP, participant: 'd71bc964@lid', id: 'MSG1', timestamp: 1_764_684_000, message: { conversation: 'Backend developer wanted, remote' } }),
    );
    if (!result.ok) throw new Error(result.reason);
    await ingest.ingest([result.event], 'live');

    status = await onboarding();
    expect(status.byId.chats).toMatchObject({ state: 'done', detail: '2 chats watched' });
    expect(status.quietChats.map((chat) => chat.name)).toEqual(['Quiet jobs']);
  });

  it('counts general instructions, inboxes and sites from what is stored', async () => {
    await db.prisma.platformSetting.create({ data: { platform: 'general', instructions: 'Remote TypeScript roles, junior or mid.' } });
    await db.prisma.source.create({ data: { url: 'https://jobs.example/', name: 'jobs.example', createdBy: 'owner' } });
    const status = await onboarding();
    expect(status.byId.instructions?.state).toBe('done');
    expect(status.byId.sites).toMatchObject({ state: 'done', detail: '1 site watched' });
    expect(status.byId.inboxes?.state).toBe('optional');
  });

  it('does not require WhatsApp or chats once a website is watched', async () => {
    await db.prisma.source.create({ data: { url: 'https://jobs.example/', name: 'jobs.example', createdBy: 'owner' } });
    // A waiting link code is still offered, just not required.
    let status = await onboarding();
    expect(status.byId.whatsapp).toMatchObject({ state: 'needs_you', required: false, detail: 'Scan the code with your phone' });
    expect(status.byId.chats).toMatchObject({ state: 'optional', required: false });
    expect(status).toMatchObject({ done: 0, required: 3 });

    link = { status: 'connecting', code: null };
    status = await onboarding();
    expect(status.byId.whatsapp).toMatchObject({ state: 'optional', required: false });
    expect(status).toMatchObject({ done: 0, required: 3 });
  });

  it('keeps WhatsApp required with an inbox when WhatsApp groups are watched, so an unlinked WhatsApp is still flagged', async () => {
    await db.prisma.emailAccount.create({ data: { address: 'alerts@example.com', password: 'encrypted-placeholder', senders: '[]' } });
    const ingest = new IngestService(db.prisma, { targetGroupName: 'reerac', selfMarker: 'testing 1 2 3' }, silentLogger);
    await ingest.upsertChats([{ jid: JOB_GROUP, type: 'group', name: 'Dev jobs' }]);
    await db.prisma.chat.updateMany({ where: { jid: JOB_GROUP }, data: { monitored: true, role: 'job_source' } });

    link = { status: 'logged_out', code: null };
    let status = await onboarding();
    expect(status.byId.whatsapp).toMatchObject({ state: 'waiting', required: true, detail: expect.stringMatching(/Unlinked/) as unknown });
    expect(status.byId.chats).toMatchObject({ state: 'waiting', required: true });

    link = { status: 'open', code: null };
    status = await onboarding();
    expect(status.byId.whatsapp).toMatchObject({ state: 'done', required: true });
  });

  it('leaves WhatsApp optional with an inbox when only Telegram channels are watched', async () => {
    await db.prisma.emailAccount.create({ data: { address: 'alerts@example.com', password: 'encrypted-placeholder', senders: '[]' } });
    await db.prisma.chat.create({ data: { jid: 'tg:-1001234567890', type: 'channel', name: 'Remote jobs', monitored: true, role: 'job_source' } });
    link = { status: 'logged_out', code: null };
    const status = await onboarding();
    expect(status.byId.whatsapp).toMatchObject({ state: 'optional', required: false });
  });

  it('says inboxes, not inboxs, for more than one', async () => {
    for (const address of ['a@example.com', 'b@example.com']) {
      await db.prisma.emailAccount.create({ data: { address, password: 'encrypted-placeholder', senders: '[]' } });
    }
    expect((await onboarding()).byId.inboxes).toMatchObject({ state: 'done', detail: '2 inboxes on' });
  });

  it('makes WhatsApp and choosing chats optional when WhatsApp is off and Telegram is not on', async () => {
    link = { status: 'off', code: null };
    const status = await onboarding();
    expect(status.byId.whatsapp).toMatchObject({ state: 'optional', required: false, detail: expect.stringMatching(/WHATSAPP_ENABLED=false/) as unknown });
    expect(status.byId.chats).toMatchObject({ state: 'optional', required: false });
    expect(status).toMatchObject({ done: 0, required: 3 });
  });

  it('still asks for chats when WhatsApp is off but Telegram is on', async () => {
    link = { status: 'off', code: null };
    app = createApp({
      prisma: db.prisma,
      whatsapp: { status: () => link.status, logout: () => Promise.resolve(), pendingLinkCode: () => link.code },
      optionalSources: { telegram: { status: () => 'open' } },
      apiKey: OWNER_KEY,
      agentApiKey: AGENT_KEY,
      logger: silentLogger,
      mediaDir: join(tmpdir(), 'wag-onboarding-media-unused'),
      events: new GatewayEvents(),
    });
    const status = await onboarding();
    expect(status.byId.whatsapp?.required).toBe(false);
    expect(status.byId.chats).toMatchObject({ state: 'needs_you', required: true });
    expect(status).toMatchObject({ required: 4 });
  });

  it('never gives a chat\'s WhatsApp id: an unnamed quiet chat is "Unnamed chat"', async () => {
    const ingest = new IngestService(db.prisma, { targetGroupName: 'reerac', selfMarker: 'testing 1 2 3' }, silentLogger);
    await ingest.upsertChats([{ jid: QUIET_GROUP, type: 'group' }]);
    await db.prisma.chat.updateMany({ where: { jid: QUIET_GROUP }, data: { monitored: true, role: 'job_source', name: null } });
    const res = await request(app).get('/api/onboarding').set(AGENT);
    expect(res.status).toBe(200);
    expect(onboardingBody.parse(res.body).data.quietChats.map((chat) => chat.name)).toEqual(['Unnamed chat']);
    expect(JSON.stringify(res.body)).not.toContain(QUIET_GROUP);
  });

  it('tells the owner to restart after WhatsApp unlinked the device', async () => {
    link = { status: 'logged_out', code: null };
    const status = await onboarding();
    expect(status.byId.whatsapp?.state).toBe('waiting');
    expect(status.byId.whatsapp?.detail).toMatch(/restart the gateway/);
  });
});
