import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp, type AppDeps } from '../../src/app.js';
import { GatewayEvents } from '../../src/lib/events.js';
import { pcm16ToFloat32, type SpeechToText } from '../../src/services/transcription.service.js';
import { silentLogger } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const OWNER_KEY = 'owner-key-0123456789-0123456789-0123456789';
const AGENT_KEY = 'agent-key-0123456789-0123456789-0123456789';
const OWNER = { Authorization: `Bearer ${OWNER_KEY}` };
const AGENT = { Authorization: `Bearer ${AGENT_KEY}` };
const AUDIO = { 'Content-Type': 'application/octet-stream' };

const errorBody = z.object({ message: z.string(), code: z.string() });
const textBody = z.object({ data: z.object({ text: z.string() }) });

/** One second of 16 kHz 16-bit audio: every sample is 16384, which is 0.5 as a float. */
function oneSecond(): Buffer {
  const buffer = Buffer.alloc(32_000);
  for (let i = 0; i < buffer.length; i += 2) buffer.writeInt16LE(16_384, i);
  return buffer;
}

let db: TestDb;
let received: Float32Array[];

function appWith(speech: SpeechToText | undefined): Express {
  const deps: AppDeps = {
    prisma: db.prisma,
    whatsapp: { status: () => 'open', logout: () => Promise.resolve() },
    apiKey: OWNER_KEY,
    agentApiKey: AGENT_KEY,
    logger: silentLogger,
    mediaDir: join(tmpdir(), 'wag-dictation-media-unused'),
    events: new GatewayEvents(),
    ...(speech ? { speech } : {}),
  };
  return createApp(deps);
}

const fakeSpeech: SpeechToText = {
  transcribePcm: (samples) => {
    received.push(samples);
    return Promise.resolve('only remote roles from this channel');
  },
};

beforeEach(() => {
  db = createTestDb();
  received = [];
});

afterEach(async () => {
  await db.cleanup();
});

describe('POST /api/transcribe (dashboard dictation)', () => {
  it('returns the text for the owner, from samples converted to floats', async () => {
    const res = await request(appWith(fakeSpeech)).post('/api/transcribe').set(OWNER).set(AUDIO).send(oneSecond());

    expect(res.status).toBe(200);
    expect(textBody.parse(res.body).data.text).toBe('only remote roles from this channel');
    expect(received).toHaveLength(1);
    expect(received[0]?.length).toBe(16_000);
    expect(received[0]?.[0]).toBe(0.5);
  });

  it('refuses the agent key with 403 without transcribing', async () => {
    const res = await request(appWith(fakeSpeech)).post('/api/transcribe').set(AGENT).set(AUDIO).send(oneSecond());

    expect(res.status).toBe(403);
    expect(errorBody.parse(res.body).code).toBe('FORBIDDEN');
    expect(received).toHaveLength(0);
  });

  it('answers 503 when transcription is off', async () => {
    const res = await request(appWith(undefined)).post('/api/transcribe').set(OWNER).set(AUDIO).send(oneSecond());

    expect(res.status).toBe(503);
    expect(errorBody.parse(res.body).code).toBe('FEATURE_UNAVAILABLE');
  });

  it.each([
    ['an empty body', Buffer.alloc(0)],
    ['under a quarter of a second', Buffer.alloc(7_998)],
    ['an odd number of bytes', Buffer.alloc(8_001)],
  ])('rejects %s with 400', async (_case, body) => {
    const res = await request(appWith(fakeSpeech)).post('/api/transcribe').set(OWNER).set(AUDIO).send(body);

    expect(res.status).toBe(400);
    expect(errorBody.parse(res.body).code).toBe('VALIDATION_ERROR');
    expect(received).toHaveLength(0);
  });

  it('rejects JSON instead of audio with 400', async () => {
    const res = await request(appWith(fakeSpeech)).post('/api/transcribe').set(OWNER).send({ audio: 'base64...' });

    expect(res.status).toBe(400);
    expect(received).toHaveLength(0);
  });

  it('rejects audio over 3 MB with 413 and a message that says why', async () => {
    const res = await request(appWith(fakeSpeech))
      .post('/api/transcribe')
      .set(OWNER)
      .set(AUDIO)
      .send(Buffer.alloc(3 * 1_048_576 + 2));

    expect(res.status).toBe(413);
    expect(errorBody.parse(res.body).message).toBe('Request body is too large (64 KB for JSON, 1 MB for a skill offer, 3 MB for dictation audio, 5 MB for a screenshot, 10 MB for a profile document).');
    expect(received).toHaveLength(0);
  });
});

describe('pcm16ToFloat32', () => {
  it('maps the 16-bit range to -1..1 and refuses an odd byte count', () => {
    const bytes = Buffer.alloc(6);
    bytes.writeInt16LE(-32_768, 0);
    bytes.writeInt16LE(0, 2);
    bytes.writeInt16LE(32_767, 4);

    expect(Array.from(pcm16ToFloat32(bytes))).toEqual([-1, 0, 32_767 / 32_768]);
    expect(() => pcm16ToFloat32(Buffer.alloc(3))).toThrow(RangeError);
  });
});

describe('/api/dictation (the agent tidies dictated instructions)', () => {
  const dictationBody = z.object({
    data: z.object({ id: z.string(), text: z.string(), subject: z.string().nullable(), status: z.enum(['pending', 'done']), tidiedText: z.string().nullable() }),
  });
  const listBody = z.object({ data: z.array(z.object({ id: z.string(), text: z.string() })) });

  let events: GatewayEvents;
  let app: Express;

  beforeEach(() => {
    events = new GatewayEvents();
    app = createApp({
      prisma: db.prisma,
      whatsapp: { status: () => 'open', logout: () => Promise.resolve() },
      apiKey: OWNER_KEY,
      agentApiKey: AGENT_KEY,
      logger: silentLogger,
      mediaDir: join(tmpdir(), 'wag-dictation-media-unused'),
      events,
    });
  });

  it('queues the owner text, tells listeners, lets the agent tidy it and the owner read the result', async () => {
    const heard: string[] = [];
    events.on('dictation.requested', ({ dictationId }) => heard.push(dictationId));

    const created = await request(app).post('/api/dictation').set(OWNER).send({ text: 'only remote rolls from see four', subject: 'C4' });
    expect(created.status).toBe(201);
    const { id, status } = dictationBody.parse(created.body).data;
    expect(status).toBe('pending');
    expect(heard).toEqual([id]);

    const waiting = await request(app).get('/api/dictation').set(AGENT);
    expect(listBody.parse(waiting.body).data.map((item) => item.text)).toEqual(['only remote rolls from see four']);

    const done = await request(app).put(`/api/dictation/${id}`).set(AGENT).send({ text: 'Only remote roles from C4.' });
    expect(done.status).toBe(200);

    const result = await request(app).get(`/api/dictation/${id}`).set(OWNER);
    expect(dictationBody.parse(result.body).data).toMatchObject({ status: 'done', tidiedText: 'Only remote roles from C4.' });
    expect(listBody.parse((await request(app).get('/api/dictation').set(AGENT)).body).data).toEqual([]);
  });

  it('lets only the owner queue a dictation or read one back', async () => {
    const created = await request(app).post('/api/dictation').set(OWNER).send({ text: 'hello' });
    const { id } = dictationBody.parse(created.body).data;

    const agentCreate = await request(app).post('/api/dictation').set(AGENT).send({ text: 'hello' });
    const agentRead = await request(app).get(`/api/dictation/${id}`).set(AGENT);

    expect([agentCreate.status, agentRead.status]).toEqual([403, 403]);
  });

  it('answers 404 for an unknown dictation and 400 for empty text or a bad id', async () => {
    const unknown = await request(app).put('/api/dictation/0b0e2f62-8a43-4c50-9a43-2f1d2e3c4b5a').set(AGENT).send({ text: 'x' });
    const empty = await request(app).post('/api/dictation').set(OWNER).send({ text: '   ' });
    const badId = await request(app).get('/api/dictation/not-an-id').set(OWNER);

    expect([unknown.status, empty.status, badId.status]).toEqual([404, 400, 400]);
  });

  it('refuses more than 20 waiting dictations with 503 BUSY', async () => {
    for (let i = 0; i < 20; i += 1) await request(app).post('/api/dictation').set(OWNER).send({ text: `note ${String(i)}` });
    const res = await request(app).post('/api/dictation').set(OWNER).send({ text: 'one too many' });

    expect(res.status).toBe(503);
    expect(errorBody.parse(res.body).code).toBe('BUSY');
  });
});
