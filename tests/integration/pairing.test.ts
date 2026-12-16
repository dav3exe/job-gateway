import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { GatewayEvents } from '../../src/lib/events.js';
import { hashSecret, PairingService, type PairingCode } from '../../src/services/pairing.service.js';
import { silentLogger } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const API_KEY = 'test-key-0123456789-0123456789-0123456789';
const AGENT_KEY = 'agent-key-0123456789-0123456789-012345678';
const DASHBOARD = 'https://app.example.com';
const OTHER_DASHBOARD = 'http://127.0.0.1:4200';

const errorBody = z.object({ message: z.string(), code: z.string() });
const startBody = z.strictObject({ data: z.strictObject({ pairingId: z.uuid(), expiresAt: z.iso.datetime() }) });
const confirmBody = z.object({
  data: z.object({ secret: z.string().startsWith('jgd_'), gatewayId: z.string(), device: z.object({ id: z.string(), name: z.string(), origin: z.string() }) }),
});
const devicesBody = z.object({ data: z.object({ items: z.array(z.object({ id: z.string(), name: z.string(), lastUsedAt: z.string().nullable() })) }) });

let db: TestDb;
let app: Express;
let shown: PairingCode[];
let cleared: number;
let now: number;

beforeEach(() => {
  db = createTestDb();
  shown = [];
  cleared = 0;
  now = Date.UTC(2026, 11, 12, 12);
  const pairing = new PairingService(db.prisma, silentLogger, {
    showCode: (code) => shown.push(code),
    clearCode: () => (cleared += 1),
    now: () => now,
  });
  app = createApp({
    prisma: db.prisma,
    whatsapp: { status: () => 'open', logout: () => Promise.resolve() },
    apiKey: API_KEY,
    agentApiKey: AGENT_KEY,
    logger: silentLogger,
    mediaDir: join(tmpdir(), 'wag-pairing-unused'),
    events: new GatewayEvents(),
    dashboardOrigins: [DASHBOARD, OTHER_DASHBOARD],
    pairing,
  });
});

afterEach(async () => {
  await db.cleanup();
});

async function start(origin = DASHBOARD) {
  const res = await request(app).post('/api/pair/start').set('Origin', origin).send({ name: 'Chrome on Windows' });
  return res;
}

async function startOk(origin = DASHBOARD): Promise<string> {
  const res = await start(origin);
  expect(res.status).toBe(201);
  return startBody.parse(res.body).data.pairingId;
}

const lastCode = (): string => shown.at(-1)?.code ?? '';
const wrongCode = (): string => (lastCode() === '000000' ? '111111' : '000000');

function confirm(pairingId: string, code: string, origin = DASHBOARD) {
  return request(app).post('/api/pair/confirm').set('Origin', origin).send({ pairingId, code });
}

async function pair(): Promise<{ secret: string; deviceId: string }> {
  const pairingId = await startOk();
  const res = await confirm(pairingId, lastCode());
  expect(res.status).toBe(201);
  const { data } = confirmBody.parse(res.body);
  return { secret: data.secret, deviceId: data.device.id };
}

describe('pairing a browser', () => {
  it('shows a 6 digit code on this computer and never returns it in the response', async () => {
    const res = await start();

    expect(res.status).toBe(201);
    expect(startBody.parse(res.body)).toBeTruthy();
    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatchObject({ origin: DASHBOARD, name: 'Chrome on Windows' });
    expect(lastCode()).toMatch(/^\d{6}$/);
    expect(JSON.stringify(res.body)).not.toContain(lastCode());
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('pairs with the right code, and the secret then works like the owner key', async () => {
    const { secret } = await pair();

    const health = await request(app).get('/api/health').set('Authorization', `Bearer ${secret}`).set('Origin', DASHBOARD);
    const devices = await request(app).get('/api/devices').set('Authorization', `Bearer ${secret}`);

    expect(health.status).toBe(200);
    expect(devices.status).toBe(200);
    expect(cleared).toBe(1);
  });

  it("returns the gateway's own id, the same for every browser and in the health check", async () => {
    const first = await startOk();
    const one = confirmBody.parse((await confirm(first, lastCode())).body).data;
    now += 3 * 60_000;
    const second = await startOk(OTHER_DASHBOARD);
    const two = confirmBody.parse((await confirm(second, lastCode(), OTHER_DASHBOARD)).body).data;
    const health = await request(app).get('/api/health').set('Authorization', `Bearer ${two.secret}`).set('Origin', OTHER_DASHBOARD);

    expect(one.gatewayId).toMatch(/^gw_[0-9a-f-]{36}$/);
    expect(two.gatewayId).toBe(one.gatewayId);
    expect(z.object({ data: z.object({ gatewayId: z.string() }) }).parse(health.body).data.gatewayId).toBe(one.gatewayId);
    expect(await db.prisma.gatewayIdentity.count()).toBe(1);
  });

  it('stores only a hash of the secret', async () => {
    const { secret, deviceId } = await pair();

    const row = await db.prisma.dashboardDevice.findUniqueOrThrow({ where: { id: deviceId } });

    expect(row.secretHash).toBe(hashSecret(secret));
    expect(JSON.stringify(row)).not.toContain(secret);
  });

  it('stops a browser the moment it is removed', async () => {
    const { secret, deviceId } = await pair();
    const auth = { Authorization: `Bearer ${secret}` };
    expect((await request(app).get('/api/jobs').set(auth)).status).toBe(200);

    const removed = await request(app).delete(`/api/devices/${deviceId}`).set('Authorization', `Bearer ${API_KEY}`);
    const after = await request(app).get('/api/jobs').set(auth);

    expect(removed.status).toBe(204);
    expect(after.status).toBe(401);
  });

  it('lists paired browsers for the owner with when each was last used, and hides them from agents', async () => {
    const { secret } = await pair();
    await request(app).get('/api/health').set('Authorization', `Bearer ${secret}`);

    const owner = await request(app).get('/api/devices').set('Authorization', `Bearer ${API_KEY}`);
    const agent = await request(app).get('/api/devices').set('Authorization', `Bearer ${AGENT_KEY}`);

    const items = devicesBody.parse(owner.body).data.items;
    expect(items).toHaveLength(1);
    expect(items[0]?.name).toBe('Chrome on Windows');
    expect(items[0]?.lastUsedAt).toBe(new Date(now).toISOString());
    expect(agent.status).toBe(403);
  });

  it("does not count a paired browser's event stream as an agent listening", async () => {
    const { secret } = await pair();
    const server: Server = await new Promise((resolve) => {
      const listening = app.listen(0, '127.0.0.1', () => { resolve(listening); });
    });
    const base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
    const listeningNow = async (): Promise<number> => {
      const res = await fetch(`${base}/api/health`, { headers: { Authorization: `Bearer ${API_KEY}` } });
      return z.object({ data: z.object({ agents: z.object({ listening: z.number() }) }) }).parse(await res.json()).data.agents.listening;
    };
    const browser = new AbortController();
    const agent = new AbortController();
    try {
      const fromBrowser = await fetch(`${base}/api/events`, { headers: { Authorization: `Bearer ${secret}`, Origin: DASHBOARD }, signal: browser.signal });
      expect(fromBrowser.status).toBe(200);
      expect(await listeningNow()).toBe(0);

      const fromAgent = await fetch(`${base}/api/events`, { headers: { Authorization: `Bearer ${AGENT_KEY}` }, signal: agent.signal });
      expect(fromAgent.status).toBe(200);
      expect(await listeningNow()).toBe(1);
    } finally {
      browser.abort();
      agent.abort();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => { resolve(); }));
    }
  });

  it('returns 404 when removing a browser that is not paired', async () => {
    const res = await request(app).delete('/api/devices/missing').set('Authorization', `Bearer ${API_KEY}`);

    expect(res.status).toBe(404);
  });

  it('refuses a made-up secret and a secret of the right shape that was never issued', async () => {
    const madeUp = await request(app).get('/api/health').set('Authorization', 'Bearer nope');
    const shaped = await request(app).get('/api/health').set('Authorization', `Bearer jgd_${'a'.repeat(43)}`);

    expect(madeUp.status).toBe(401);
    expect(shaped.status).toBe(401);
  });
});

describe('pairing rules', () => {
  it('needs a website: a request without Origin is refused', async () => {
    const res = await request(app).post('/api/pair/start').send({ name: 'curl' });

    expect(res.status).toBe(400);
    expect(shown).toHaveLength(0);
  });

  it('refuses a website not in DASHBOARD_ORIGINS before showing any code', async () => {
    const res = await start('https://evil.example');

    expect(res.status).toBe(403);
    expect(shown).toHaveLength(0);
  });

  it('allows 5 wrong codes, then ends the pairing so even the right code fails', async () => {
    const pairingId = await startOk();
    const code = lastCode();

    const wrong = [];
    for (let i = 0; i < 5; i += 1) wrong.push((await confirm(pairingId, wrongCode())).status);
    const right = await confirm(pairingId, code);

    expect(wrong).toEqual([400, 400, 400, 400, 400]);
    expect(errorBody.parse(right.body).code).toBe('PAIRING_FAILED');
    expect(right.status).toBe(410);
    expect(cleared).toBe(1);
  });

  it('expires the code after 2 minutes', async () => {
    const pairingId = await startOk();
    now += 2 * 60_000;

    const res = await confirm(pairingId, lastCode());

    expect(res.status).toBe(410);
  });

  it('accepts the code just before it expires', async () => {
    const pairingId = await startOk();
    now += 2 * 60_000 - 1;

    const res = await confirm(pairingId, lastCode());

    expect(res.status).toBe(201);
  });

  it('refuses the code from a different website than the one that started', async () => {
    const pairingId = await startOk(DASHBOARD);

    const res = await confirm(pairingId, lastCode(), OTHER_DASHBOARD);

    expect(res.status).toBe(410);
  });

  it('runs one pairing at a time', async () => {
    await startOk();

    const second = await start(OTHER_DASHBOARD);

    expect(second.status).toBe(409);
    expect(shown).toHaveLength(1);
  });

  it('limits pairings to 5 starts in 10 minutes', async () => {
    const statuses = [];
    for (let i = 0; i < 6; i += 1) {
      const res = await start();
      statuses.push(res.status);
      // Finish each pairing so the next one may start straight away.
      if (res.status === 201) await confirm(startBody.parse(res.body).data.pairingId, lastCode());
      now += 60_000;
    }

    expect(statuses).toEqual([201, 201, 201, 201, 201, 429]);
  });

  it('allows starting again once the 10 minutes have passed', async () => {
    for (let i = 0; i < 5; i += 1) {
      await startOk();
      now += 2 * 60_000;
    }
    now += 10 * 60_000;

    expect((await start()).status).toBe(201);
  });

  it('validates the code format and the pairing id', async () => {
    const pairingId = await startOk();

    const short = await confirm(pairingId, '123');
    const badId = await confirm('not-a-uuid', lastCode());

    expect(short.status).toBe(400);
    expect(errorBody.parse(short.body).code).toBe('VALIDATION_ERROR');
    expect(badId.status).toBe(400);
  });
});
