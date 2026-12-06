import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { GatewayEvents } from '../../src/lib/events.js';
import { IngestService } from '../../src/services/ingest.service.js';
import { normalizeMessage } from '../../src/whatsapp/normalize.js';
import type { ConnectionStatus } from '../../src/whatsapp/whatsapp-adapter.js';
import { silentLogger, syntheticMessage } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const API_KEY = 'test-key-0123456789-0123456789-0123456789';
const AUTH = { Authorization: `Bearer ${API_KEY}` };
const GROUP = '934ac5b5@g.us';
const SELF = '51779746@lid';

/** Response contracts. Parsing every body also checks the API keeps its documented shape. */
const errorBody = z.object({ message: z.string(), code: z.string() });
const chatItem = z.looseObject({ id: z.string(), role: z.string().nullable(), monitored: z.boolean(), messageCount: z.number() });
const messageItem = z.looseObject({
  waMessageId: z.string(),
  chatRole: z.string().nullable(),
  isForwarded: z.boolean(),
  links: z.array(z.string()),
  emails: z.array(z.string()),
});
const pageOf = <T extends z.ZodType>(item: T) =>
  z.object({ data: z.object({ items: z.array(item), nextCursor: z.string().nullable() }) });
const chatPage = pageOf(chatItem);
const messagePage = pageOf(messageItem);
const chatBody = z.object({ data: chatItem });
const healthBody = z.object({ data: z.object({ status: z.literal('ok'), whatsapp: z.string(), lastMessageReceivedAt: z.string().nullable() }) });
const capabilitiesBody = z.object({ data: z.record(z.string(), z.object({ status: z.string(), note: z.string() })) });
const ids = (body: unknown) => messagePage.parse(body).data.items.map((item) => item.waMessageId);

let db: TestDb;
let app: Express;
let whatsappStatus: ConnectionStatus;
const logout = vi.fn(() => Promise.resolve());
// Not used by these tests; media endpoints are covered in pipeline.test.ts.
const mediaDir = join(tmpdir(), "wag-api-media-unused");

function post(remoteJid: string, id: string, minutesAgo: number, text: string, extra: { forwarded?: boolean } = {}) {
  const result = normalizeMessage(
    syntheticMessage({
      remoteJid,
      id,
      participant: remoteJid === GROUP ? 'd71bc964@lid' : undefined,
      timestamp: 1_764_684_000 - minutesAgo * 60,
      message: extra.forwarded
        ? { extendedTextMessage: { text, contextInfo: { isForwarded: true, forwardingScore: 1 } } }
        : { conversation: text },
    }),
  );
  if (!result.ok) throw new Error(result.reason);
  return result.event;
}

beforeEach(async () => {
  db = createTestDb();
  whatsappStatus = 'open';
  logout.mockClear();
  const ingest = new IngestService(db.prisma, { targetGroupName: 'reerac', selfMarker: 'testing 1 2 3' }, silentLogger);
  await ingest.upsertChats([
    { jid: GROUP, type: 'group', name: 'Reerac Group 5' },
    { jid: '999@g.us', type: 'group', name: 'Family' },
  ]);
  await ingest.seedSelf([SELF, '05d2cd9d@s.whatsapp.net']);
  await ingest.ingest(
    [
      post(GROUP, 'G1', 50, 'Backend Developer at Acme. Apply: https://acme.example/jobs/1. Deadline Friday.'),
      post(GROUP, 'G2', 40, 'Frontend role, send CV to Careers@Acme.example'),
      post(GROUP, 'G3', 30, 'Data analyst, apply via www.jobs.example/apply'),
      post(GROUP, 'G4', 20, 'Product designer (remote)'),
      post(SELF, 'S1', 10, 'Forwarded: DevOps engineer, hr@ops.example', { forwarded: true }),
    ],
    'live',
  );
  app = createApp({
    prisma: db.prisma,
    whatsapp: { status: () => whatsappStatus, logout },
    apiKey: API_KEY,
    logger: silentLogger,
    mediaDir,
    events: new GatewayEvents(),
  });
});

afterEach(async () => {
  await db.cleanup();
});

async function jobGroupId(): Promise<string> {
  return (await db.prisma.chat.findUniqueOrThrow({ where: { jid: GROUP } })).id;
}

describe('authentication', () => {
  it('rejects a request with no API key', async () => {
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(401);
    expect(errorBody.parse(res.body)).toEqual({ message: 'Missing or invalid API key.', code: 'UNAUTHORIZED' });
  });

  it('rejects a wrong key and a key sent without the Bearer scheme', async () => {
    const wrong = await request(app).get('/api/health').set('Authorization', 'Bearer nope');
    const noScheme = await request(app).get('/api/health').set('Authorization', API_KEY);

    expect(wrong.status).toBe(401);
    expect(noScheme.status).toBe(401);
  });

  it('rejects unauthenticated destructive calls before reading the body', async () => {
    const res = await request(app).post('/api/session/logout').send({ confirm: 'LOGOUT' });

    expect(res.status).toBe(401);
    expect(logout).not.toHaveBeenCalled();
  });
});

describe('GET /api/health and /api/capabilities', () => {
  it('reports the WhatsApp connection and the last stored message time', async () => {
    const res = await request(app).get('/api/health').set(AUTH);

    expect(res.status).toBe(200);
    const { data } = healthBody.parse(res.body);
    expect(data).toMatchObject({ status: 'ok', whatsapp: 'open' });
    expect(typeof data.lastMessageReceivedAt).toBe('string');
  });

  it('reports Telegram and email alerts as off when not set up, and how many chats are watched per app', async () => {
    const res = await request(app).get('/api/health').set(AUTH);

    expect(res.body).toMatchObject({
      data: {
        telegram: 'off',
        emailAlerts: { enabled: false, lastCheckedAt: null, lastError: null, inboxes: 0, failing: 0 },
        // The job group and the self contact; the Family group is not watched.
        watching: { whatsapp: 2, telegram: 0 },
      },
    });
  });

  it('says channels are unverified, not supported', async () => {
    const res = await request(app).get('/api/capabilities').set(AUTH);

    const { data } = capabilitiesBody.parse(res.body);
    expect(data.channel?.status).toBe('unverified');
    expect(data.group?.status).toBe('supported');
  });
});

describe('chats', () => {
  it('lists monitored chats with roles and counts, without exposing WhatsApp identifiers', async () => {
    const res = await request(app).get('/api/chats?monitored=true').set(AUTH);

    expect(res.status).toBe(200);
    const { items } = chatPage.parse(res.body).data;
    expect(items.map((chat) => [chat.role, chat.messageCount]).sort()).toEqual([
      ['job_source', 4],
      ['self', 1],
    ]);
    expect(JSON.stringify(res.body)).not.toMatch(/@(g\.us|lid|s\.whatsapp\.net)/);
  });

  it('turns monitoring off for a chat', async () => {
    const id = await jobGroupId();

    const res = await request(app).patch(`/api/chats/${id}`).set(AUTH).send({ monitored: false });

    expect(res.status).toBe(200);
    expect(chatBody.parse(res.body).data).toMatchObject({ id, monitored: false, role: 'job_source' });
  });

  it('rejects invalid, unknown and empty update bodies with 400', async () => {
    const id = await jobGroupId();

    const wrongType = await request(app).patch(`/api/chats/${id}`).set(AUTH).send({ monitored: 'yes' });
    const unknownField = await request(app).patch(`/api/chats/${id}`).set(AUTH).send({ monitored: true, admin: true });
    const empty = await request(app).patch(`/api/chats/${id}`).set(AUTH).send({});

    for (const res of [wrongType, unknownField, empty]) {
      expect(res.status).toBe(400);
      expect(errorBody.parse(res.body).code).toBe('VALIDATION_ERROR');
    }
  });

  it('returns 404 for a chat that does not exist', async () => {
    const res = await request(app).patch('/api/chats/missing').set(AUTH).send({ monitored: true });

    expect(res.status).toBe(404);
    expect(errorBody.parse(res.body)).toEqual({ message: 'Chat not found.', code: 'NOT_FOUND' });
  });
});

describe('GET /api/messages', () => {
  it('returns job-group posts newest first with links and emails pulled out', async () => {
    const res = await request(app).get('/api/messages?role=job_source').set(AUTH);

    expect(res.status).toBe(200);
    const { items, nextCursor } = messagePage.parse(res.body).data;
    expect(items.map((item) => item.waMessageId)).toEqual(['G4', 'G3', 'G2', 'G1']);
    expect(items.every((item) => item.chatRole === 'job_source')).toBe(true);
    expect(items[3]?.links).toEqual(['https://acme.example/jobs/1']);
    expect(items[2]?.emails).toEqual(['careers@acme.example']);
    expect(items[1]?.links).toEqual(['www.jobs.example/apply']);
    expect(nextCursor).toBeNull();
  });

  it('filters to forwarded messages from my other number', async () => {
    const res = await request(app).get('/api/messages?role=self&forwarded=true').set(AUTH);

    const { items } = messagePage.parse(res.body).data;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ waMessageId: 'S1', isForwarded: true, emails: ['hr@ops.example'] });
  });

  it('searches text case-insensitively', async () => {
    const res = await request(app).get('/api/messages?q=backend%20DEVELOPER').set(AUTH);

    expect(ids(res.body)).toEqual(['G1']);
  });

  it('pages through every message exactly once with the cursor', async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const query: string = cursor ? `limit=2&cursor=${cursor}` : 'limit=2';
      const res = await request(app).get(`/api/messages?${query}`).set(AUTH);
      expect(res.status).toBe(200);
      const { data } = messagePage.parse(res.body);
      seen.push(...data.items.map((item) => item.waMessageId));
      cursor = data.nextCursor;
    } while (cursor);

    expect(seen).toEqual(['S1', 'G4', 'G3', 'G2', 'G1']);
  });

  it('rejects an oversized limit, a zero limit, a bad date and a forged cursor', async () => {
    const responses = await Promise.all([
      request(app).get('/api/messages?limit=500').set(AUTH),
      request(app).get('/api/messages?limit=0').set(AUTH),
      request(app).get('/api/messages?after=yesterday').set(AUTH),
      request(app).get('/api/messages?cursor=not-a-cursor').set(AUTH),
    ]);

    for (const res of responses) {
      expect(res.status).toBe(400);
      expect(errorBody.parse(res.body).code).toBe('VALIDATION_ERROR');
    }
  });

  it('hides messages from a chat once monitoring is turned off', async () => {
    const id = await jobGroupId();
    await request(app).patch(`/api/chats/${id}`).set(AUTH).send({ monitored: false });

    const res = await request(app).get('/api/messages?role=job_source').set(AUTH);

    expect(messagePage.parse(res.body).data.items).toEqual([]);
  });
});

describe('GET and DELETE /api/chats/:id/messages', () => {
  it('lists one chat and returns 404 for an unknown chat', async () => {
    const id = await jobGroupId();

    const ok = await request(app).get(`/api/chats/${id}/messages?limit=1`).set(AUTH);
    const missing = await request(app).get('/api/chats/missing/messages').set(AUTH);

    const { data } = messagePage.parse(ok.body);
    expect(data.items).toHaveLength(1);
    expect(typeof data.nextCursor).toBe('string');
    expect(missing.status).toBe(404);
  });

  it('only purges stored messages with ?confirm=true', async () => {
    const id = await jobGroupId();

    const refused = await request(app).delete(`/api/chats/${id}/messages`).set(AUTH);
    const purged = await request(app).delete(`/api/chats/${id}/messages?confirm=true`).set(AUTH);

    expect(refused.status).toBe(400);
    expect(z.object({ data: z.object({ deleted: z.number() }) }).parse(purged.body).data).toEqual({ deleted: 4 });
    expect(await db.prisma.message.count({ where: { chatId: id } })).toBe(0);
  });
});

describe('POST /api/session/logout', () => {
  it('requires the explicit confirmation body', async () => {
    const res = await request(app).post('/api/session/logout').set(AUTH).send({});

    expect(res.status).toBe(400);
    expect(logout).not.toHaveBeenCalled();
  });

  it('unlinks when confirmed and connected', async () => {
    const res = await request(app).post('/api/session/logout').set(AUTH).send({ confirm: 'LOGOUT' });

    expect(res.status).toBe(200);
    expect(z.object({ data: z.object({ loggedOut: z.boolean() }) }).parse(res.body).data).toEqual({ loggedOut: true });
    expect(logout).toHaveBeenCalledOnce();
  });

  it('answers 503 when WhatsApp is not connected', async () => {
    whatsappStatus = 'closed';

    const res = await request(app).post('/api/session/logout').set(AUTH).send({ confirm: 'LOGOUT' });

    expect(res.status).toBe(503);
    expect(errorBody.parse(res.body).code).toBe('WHATSAPP_UNAVAILABLE');
  });
});

describe('malformed requests', () => {
  it('answers bad JSON and unknown routes in the standard error shape', async () => {
    const badJson = await request(app)
      .patch('/api/chats/x')
      .set(AUTH)
      .set('Content-Type', 'application/json')
      .send('{"monitored":');
    const unknown = await request(app).get('/api/nope').set(AUTH);

    expect(badJson.status).toBe(400);
    expect(errorBody.parse(badJson.body).code).toBe('VALIDATION_ERROR');
    expect(unknown.status).toBe(404);
    expect(errorBody.parse(unknown.body)).toEqual({ message: 'Route not found.', code: 'NOT_FOUND' });
  });
});
