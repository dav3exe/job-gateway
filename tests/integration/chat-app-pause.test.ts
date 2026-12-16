import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { GatewayEvents } from '../../src/lib/events.js';
import { ChatAppService } from '../../src/services/chat-app.service.js';
import type { ConnectionStatus } from '../../src/whatsapp/whatsapp-adapter.js';
import { silentLogger } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const OWNER_KEY = 'owner-key-0123456789-0123456789-0123456789';
const AGENT_KEY = 'agent-key-0123456789-0123456789-0123456789';
const OWNER = { Authorization: `Bearer ${OWNER_KEY}` };
const AGENT = { Authorization: `Bearer ${AGENT_KEY}` };

const errorBody = z.object({ message: z.string(), code: z.string() });
const resultBody = z.object({ data: z.object({ app: z.string(), status: z.string(), pausedAt: z.string().nullable() }) });
const healthBody = z.object({
  data: z.object({ whatsapp: z.string(), telegram: z.string(), pausedAt: z.object({ whatsapp: z.string().nullable(), telegram: z.string().nullable() }) }),
});

/** A fake WhatsApp link that records what was asked of it. */
function fakeWhatsapp(start: ConnectionStatus) {
  const fake = {
    state: start,
    calls: [] as string[],
    status: () => fake.state,
    logout: () => Promise.resolve(),
    pause: () => {
      fake.calls.push('pause');
      fake.state = 'paused';
      return Promise.resolve();
    },
    resume: () => {
      fake.calls.push('resume');
      fake.state = 'open';
      return Promise.resolve();
    },
  };
  return fake;
}

/** A fake Telegram client; `canStart` false stands for a saved login that no longer works. */
function fakeTelegram(start: 'off' | 'open' | 'paused') {
  const fake = {
    state: start,
    canStart: true,
    status: () => fake.state,
    pause: () => {
      fake.state = 'paused';
      return Promise.resolve();
    },
    resume: () => {
      if (!fake.canStart) return Promise.resolve(false);
      fake.state = 'open';
      return Promise.resolve(true);
    },
  };
  return fake;
}

let db: TestDb;
let app: Express;
let whatsapp: ReturnType<typeof fakeWhatsapp>;
let telegram: ReturnType<typeof fakeTelegram>;

function build(options: { telegram?: boolean } = {}): Express {
  const withTelegram = options.telegram ?? true;
  return createApp({
    prisma: db.prisma,
    whatsapp,
    optionalSources: withTelegram ? { telegram } : {},
    chatApps: new ChatAppService(db.prisma, { whatsapp, telegram: withTelegram ? telegram : undefined }, silentLogger),
    apiKey: OWNER_KEY,
    agentApiKey: AGENT_KEY,
    logger: silentLogger,
    mediaDir: join(tmpdir(), 'wag-pause-media-unused'),
    events: new GatewayEvents(),
  });
}

async function health() {
  const res = await request(app).get('/api/health').set(OWNER);
  expect(res.status).toBe(200);
  return healthBody.parse(res.body).data;
}

beforeEach(() => {
  db = createTestDb();
  whatsapp = fakeWhatsapp('open');
  telegram = fakeTelegram('open');
  app = build();
});

afterEach(async () => {
  await db.cleanup();
});

describe('POST /api/session/<app>/pause and /resume', () => {
  it('pauses WhatsApp without unlinking, and the health check says paused since when', async () => {
    const res = await request(app).post('/api/session/whatsapp/pause').set(OWNER);
    expect(res.status).toBe(200);
    const body = resultBody.parse(res.body).data;
    expect(body).toMatchObject({ app: 'whatsapp', status: 'paused' });
    expect(whatsapp.calls).toEqual(['pause']);

    const status = await health();
    expect(status.whatsapp).toBe('paused');
    expect(status.pausedAt).toEqual({ whatsapp: body.pausedAt, telegram: null });
  });

  it('keeps the first pause time when paused twice, and asks the link to pause only once', async () => {
    const first = resultBody.parse((await request(app).post('/api/session/whatsapp/pause').set(OWNER)).body).data;
    const second = resultBody.parse((await request(app).post('/api/session/whatsapp/pause').set(OWNER)).body).data;
    expect(second.pausedAt).toBe(first.pausedAt);
    expect(whatsapp.calls).toEqual(['pause']);
  });

  it('resumes WhatsApp and clears the pause', async () => {
    await request(app).post('/api/session/whatsapp/pause').set(OWNER);
    const res = await request(app).post('/api/session/whatsapp/resume').set(OWNER);
    expect(res.status).toBe(200);
    expect(resultBody.parse(res.body).data).toEqual({ app: 'whatsapp', status: 'open', pausedAt: null });
    expect(whatsapp.calls).toEqual(['pause', 'resume']);
    expect((await health()).pausedAt.whatsapp).toBeNull();
  });

  it('remembers the pause in the database, so a restarted gateway can stay paused', async () => {
    await request(app).post('/api/session/telegram/pause').set(OWNER);
    const fresh = new ChatAppService(db.prisma, { whatsapp: fakeWhatsapp('starting'), telegram: fakeTelegram('off') }, silentLogger);
    const since = await fresh.pausedSince();
    expect(since.telegram).toEqual(expect.any(String));
    expect(since.whatsapp).toBeNull();
  });

  it('leaves Telegram paused and answers 503 when it cannot connect again', async () => {
    await request(app).post('/api/session/telegram/pause').set(OWNER);
    telegram.canStart = false;
    const res = await request(app).post('/api/session/telegram/resume').set(OWNER);
    expect(res.status).toBe(503);
    expect(errorBody.parse(res.body).code).toBe('TELEGRAM_UNAVAILABLE');
    const status = await health();
    expect(status.telegram).toBe('paused');
    expect(status.pausedAt.telegram).toEqual(expect.any(String));
  });

  it('refuses to pause Telegram when it is not set up, or not connected', async () => {
    app = build({ telegram: false });
    const missing = await request(app).post('/api/session/telegram/pause').set(OWNER);
    expect(missing.status).toBe(409);
    expect(errorBody.parse(missing.body).code).toBe('CONFLICT');

    telegram = fakeTelegram('off');
    app = build();
    expect((await request(app).post('/api/session/telegram/pause').set(OWNER)).status).toBe(409);
  });

  it('refuses to pause WhatsApp after it was unlinked, or when it is turned off in .env', async () => {
    whatsapp.state = 'logged_out';
    expect((await request(app).post('/api/session/whatsapp/pause').set(OWNER)).status).toBe(409);
    whatsapp.state = 'off';
    expect((await request(app).post('/api/session/whatsapp/pause').set(OWNER)).status).toBe(409);
    expect(whatsapp.calls).toEqual([]);
  });

  it('is owner only: the agent key gets 403 and nothing is paused', async () => {
    const res = await request(app).post('/api/session/whatsapp/pause').set(AGENT);
    expect(res.status).toBe(403);
    expect(whatsapp.calls).toEqual([]);
  });

  it('answers 400 for an app it does not know', async () => {
    const res = await request(app).post('/api/session/email/pause').set(OWNER);
    expect(res.status).toBe(400);
    expect(errorBody.parse(res.body).code).toBe('VALIDATION_ERROR');
  });
});
