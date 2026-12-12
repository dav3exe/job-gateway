import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp, type AppDeps } from '../../src/app.js';
import { GatewayEvents } from '../../src/lib/events.js';
import { silentLogger } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const API_KEY = 'test-key-0123456789-0123456789-0123456789';
const AUTH = { Authorization: `Bearer ${API_KEY}` };
const DASHBOARD = 'https://app.example.com';
const errorBody = z.object({ message: z.string(), code: z.string() });

let db: TestDb;

function makeApp(extra: Partial<AppDeps> = {}): Express {
  return createApp({
    prisma: db.prisma,
    whatsapp: { status: () => 'open', logout: () => Promise.resolve(), pendingLinkCode: () => null },
    apiKey: API_KEY,
    logger: silentLogger,
    mediaDir: join(tmpdir(), 'wag-local-access-unused'),
    events: new GatewayEvents(),
    dashboardOrigins: [DASHBOARD],
    ...extra,
  });
}

beforeEach(() => {
  db = createTestDb();
});

afterEach(async () => {
  await db.cleanup();
});

describe('Host check (DNS rebinding)', () => {
  it('refuses a request addressed to another domain, even with a valid key', async () => {
    const res = await request(makeApp()).get('/api/health').set(AUTH).set('Host', 'rebind.example:4100');

    expect(res.status).toBe(421);
    expect(errorBody.parse(res.body).code).toBe('WRONG_HOST');
  });

  it('refuses the open guide routes for another domain too', async () => {
    const res = await request(makeApp()).get('/api/guide').set('Host', 'rebind.example');

    expect(res.status).toBe(421);
  });

  it.each(['127.0.0.1:4100', 'localhost:4100', '[::1]:4100'])('answers a request addressed to %s', async (host) => {
    const res = await request(makeApp()).get('/api/health').set(AUTH).set('Host', host);

    expect(res.status).toBe(200);
  });

  it('accepts any host when remote access is on (allowedHostnames null)', async () => {
    const res = await request(makeApp({ allowedHostnames: null })).get('/api/health').set(AUTH).set('Host', 'gateway.lan:4100');

    expect(res.status).toBe(200);
  });
});

describe('Website access (CORS)', () => {
  it('lets the dashboard read a response, naming its origin exactly', async () => {
    const res = await request(makeApp()).get('/api/health').set(AUTH).set('Origin', DASHBOARD);

    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe(DASHBOARD);
    expect(res.headers['vary']).toContain('Origin');
  });

  it('answers the dashboard preflight without a key, allowing the Authorization header', async () => {
    const res = await request(makeApp())
      .options('/api/jobs')
      .set('Origin', DASHBOARD)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'authorization, content-type');

    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe(DASHBOARD);
    expect(res.headers['access-control-allow-methods']).toBe('GET, POST, PUT, PATCH, DELETE');
    expect(res.headers['access-control-allow-headers']).toBe('Authorization, Content-Type');
    expect(res.headers['access-control-allow-private-network']).toBeUndefined();
  });

  it("allows Chrome's private network preflight for the dashboard", async () => {
    const res = await request(makeApp())
      .options('/api/jobs')
      .set('Origin', DASHBOARD)
      .set('Access-Control-Request-Method', 'GET')
      .set('Access-Control-Request-Private-Network', 'true');

    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-private-network']).toBe('true');
  });

  it('refuses another website, even with a valid key, and does not name it', async () => {
    const res = await request(makeApp()).get('/api/jobs').set(AUTH).set('Origin', 'https://other.example');

    expect(res.status).toBe(403);
    expect(errorBody.parse(res.body).code).toBe('ORIGIN_NOT_ALLOWED');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it("refuses another website's preflight, including the private network one", async () => {
    const res = await request(makeApp())
      .options('/api/jobs')
      .set('Origin', 'https://other.example')
      .set('Access-Control-Request-Method', 'GET')
      .set('Access-Control-Request-Private-Network', 'true');

    expect(res.status).toBe(403);
    expect(res.headers['access-control-allow-private-network']).toBeUndefined();
  });

  it.each(['null', `${DASHBOARD}/`, 'https://app.example.com.evil.example', 'http://app.example.com'])('treats the look-alike origin %s as another website', async (origin) => {
    const res = await request(makeApp()).get('/api/health').set(AUTH).set('Origin', origin);

    expect(res.status).toBe(403);
  });

  it('still needs a key from the dashboard, and lets it read the 401', async () => {
    const res = await request(makeApp()).get('/api/health').set('Origin', DASHBOARD);

    expect(res.status).toBe(401);
    expect(res.headers['access-control-allow-origin']).toBe(DASHBOARD);
  });

  it('refuses every website when no dashboard origin is set', async () => {
    const res = await request(makeApp({ dashboardOrigins: [] })).get('/api/health').set(AUTH).set('Origin', DASHBOARD);

    expect(res.status).toBe(403);
  });

  it('leaves requests without an Origin (agents, scripts) unchanged', async () => {
    const app = makeApp();
    const withKey = await request(app).get('/api/health').set(AUTH);
    const withoutKey = await request(app).get('/api/health');

    expect(withKey.status).toBe(200);
    expect(withKey.headers['access-control-allow-origin']).toBeUndefined();
    expect(withoutKey.status).toBe(401);
  });
});
