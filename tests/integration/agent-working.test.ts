import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp, WATCHER_HEADER } from '../../src/app.js';
import { GatewayEvents } from '../../src/lib/events.js';
import { silentLogger } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const OWNER_KEY = 'owner-key-0123456789-0123456789-0123456789';
const AGENT_KEY = 'agent-key-0123456789-0123456789-0123456789';
const OWNER = { Authorization: `Bearer ${OWNER_KEY}` };
const AGENT = { Authorization: `Bearer ${AGENT_KEY}` };

const agentsBody = z.object({ data: z.object({ agents: z.object({ working: z.boolean(), lastActivityAt: z.string().nullable() }) }) });

let db: TestDb;
let app: Express;

async function agents() {
  const res = await request(app).get('/api/health').set(OWNER);
  expect(res.status).toBe(200);
  return agentsBody.parse(res.body).data.agents;
}

beforeEach(() => {
  db = createTestDb();
  app = createApp({
    prisma: db.prisma,
    whatsapp: { status: () => 'open', logout: () => Promise.resolve() },
    apiKey: OWNER_KEY,
    agentApiKey: AGENT_KEY,
    logger: silentLogger,
    mediaDir: join(tmpdir(), 'wag-agent-working-unused'),
    events: new GatewayEvents(),
  });
});

afterEach(async () => {
  await db.cleanup();
});

describe('agents.working in GET /api/health', () => {
  it('is false until the agent makes a call', async () => {
    expect(await agents()).toEqual({ working: false, lastActivityAt: null });
  });

  it('turns true when the agent key reads jobs', async () => {
    expect((await request(app).get('/api/jobs').set(AGENT)).status).toBe(200);
    const status = await agents();
    expect(status.working).toBe(true);
    expect(status.lastActivityAt).toEqual(expect.any(String));
  });

  it('ignores the owner key, so the dashboard checking health never counts as the agent working', async () => {
    await request(app).get('/api/jobs').set(OWNER);
    expect((await agents()).working).toBe(false);
  });

  it("ignores the watcher's own checks, marked with its header", async () => {
    await request(app).get('/api/jobs/summary').set({ ...AGENT, [WATCHER_HEADER]: '1' });
    expect((await agents()).working).toBe(false);
  });

  it('ignores a call with no valid key', async () => {
    expect((await request(app).get('/api/jobs')).status).toBe(401);
    expect((await agents()).working).toBe(false);
  });
});
