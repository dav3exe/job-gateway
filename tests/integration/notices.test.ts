import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { loadEnv } from '../../src/config/env.js';
import { GatewayEvents } from '../../src/lib/events.js';
import { NoticeService } from '../../src/services/notice.service.js';
import { silentLogger } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const OWNER_KEY = 'owner-key-0123456789-0123456789-0123456789';
const AGENT_KEY = 'agent-key-0123456789-0123456789-0123456789';
const AGENT = { Authorization: `Bearer ${AGENT_KEY}` };
const SITE = 'https://site.example';

const FIRST = { id: '11111111-1111-4111-8111-111111111111', title: 'A new tool', body: 'Agents can read notices.', postedAt: '2026-12-19T09:00:00.000Z', expiresAt: null };
const SECOND = { id: '22222222-2222-4222-8222-222222222222', title: 'Over soon', body: 'For a day.', postedAt: '2026-12-19T10:00:00.000Z', expiresAt: '2026-12-20T10:00:00.000Z' };

const itemsBody = z.object({ data: z.object({ items: z.array(z.object({ id: z.string(), title: z.string(), body: z.string(), readAt: z.string().nullable() })) }) });

let db: TestDb;
let app: Express;
let events: GatewayEvents;
let notices: NoticeService;
let posted: string[];
let clock: Date;

beforeEach(() => {
  db = createTestDb();
  events = new GatewayEvents();
  posted = [];
  clock = new Date('2026-12-19T12:00:00Z');
  events.on('notice.posted', ({ noticeId }) => posted.push(noticeId));
  notices = new NoticeService(db.prisma, events, () => clock);
  app = createApp({
    prisma: db.prisma,
    whatsapp: { status: () => 'open', logout: () => Promise.resolve() },
    apiKey: OWNER_KEY,
    agentApiKey: AGENT_KEY,
    logger: silentLogger,
    mediaDir: join(tmpdir(), 'wag-notices-media-unused'),
    events,
  });
});
afterEach(async () => {
  await db.cleanup();
});

const answers = (body: unknown, status = 200): typeof fetch => () => Promise.resolve(new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }));
const refresh = (body: unknown, status?: number) => notices.refresh(SITE, silentLogger, answers(body, status));
const titles = async () => (await notices.list()).map((notice) => notice.title);

describe('reading the website', () => {
  it('sends nothing about the owner: one plain address, no key, cookie or query', async () => {
    const calls: Parameters<typeof fetch>[] = [];
    await notices.refresh(SITE, silentLogger, (...call) => {
      calls.push(call);
      return answers({ data: [] })(...call);
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.[0]).toBe(`${SITE}/api/notices`);
    expect(Object.keys(calls[0]?.[1] ?? {}).sort()).toEqual(['redirect', 'signal']);
  });

  it('keeps each notice once and announces it once', async () => {
    await refresh({ data: [SECOND, FIRST] });
    await refresh({ data: [SECOND, FIRST] });
    expect(await titles()).toEqual(['Over soon', 'A new tool']);
    expect(posted.sort()).toEqual([FIRST.id, SECOND.id]);
  });

  it('hides a withdrawn notice, and does not announce it again if it comes back', async () => {
    await refresh({ data: [FIRST] });
    await refresh({ data: [] });
    expect(await titles()).toEqual([]);
    await refresh({ data: [FIRST] });
    expect(await titles()).toEqual(['A new tool']);
    expect(posted).toEqual([FIRST.id]);
  });

  it('hides a notice past its end, and never announces one that had ended already', async () => {
    await refresh({ data: [SECOND] });
    clock = new Date('2026-12-21T00:00:00Z');
    expect(await titles()).toEqual([]);
    await refresh({ data: [SECOND, { ...SECOND, id: FIRST.id }] });
    expect(posted).toEqual([SECOND.id]);
  });

  it('changes nothing when the website fails or answers something else', async () => {
    await refresh({ data: [FIRST] });
    for (const [body, status] of [
      [{ data: [] }, 500],
      ['<html>', 200],
      [{}, 200],
      [{ data: [{ ...SECOND, body: 'x'.repeat(1001) }] }, 200],
      [{ data: Array.from({ length: 21 }, () => SECOND) }, 200],
      ['x'.repeat(300_000), 200],
    ] as const) {
      await refresh(body, status);
    }
    await notices.refresh(SITE, silentLogger, () => Promise.reject(new Error('offline')));
    expect(await titles()).toEqual(['A new tool']);
    expect(posted).toEqual([FIRST.id]);
  });
});

describe('the agent', () => {
  it('lists notices and marks one read', async () => {
    await refresh({ data: [FIRST] });
    const list = async (query = '') => itemsBody.parse((await request(app).get(`/api/notices${query}`).set(AGENT)).body).data.items;
    expect(await list('?unread=true')).toMatchObject([{ id: FIRST.id, body: FIRST.body, readAt: null }]);

    const read: string[] = [];
    events.on('notice.read', ({ noticeId }) => read.push(noticeId));
    for (let twice = 0; twice < 2; twice += 1) {
      expect((await request(app).post(`/api/notices/${FIRST.id}/read`).set(AGENT)).status).toBe(200);
    }
    expect(read).toEqual([FIRST.id]);
    expect(await list('?unread=true')).toEqual([]);
    expect((await list())[0]?.readAt).toEqual(expect.any(String));
  });

  it('gets 404 for a notice that is not there, and 401 without a key', async () => {
    expect((await request(app).post(`/api/notices/${SECOND.id}/read`).set(AGENT)).status).toBe(404);
    expect((await request(app).get('/api/notices')).status).toBe(401);
  });
});

describe('NOTICES_URL', () => {
  const load = (NOTICES_URL?: string) => loadEnv({ AUTH_ENCRYPTION_KEY: Buffer.alloc(32).toString('base64'), API_KEY: OWNER_KEY, ...(NOTICES_URL === undefined ? {} : { NOTICES_URL }) }).NOTICES_URL;
  it('is the hosted site unless set, and empty turns notices off', () => {
    expect(load()).toMatch(/^https:\/\//);
    expect(load('')).toBe('');
    expect(() => load('http://elsewhere.example')).toThrow('NOTICES_URL');
  });
});

/** Runs the real watcher (--until-work) against a server and returns what it printed. */
async function watch(listener: Parameters<typeof createServer>[1] & object, stopWhen: (output: string) => boolean, act?: () => Promise<void>): Promise<string> {
  const server = createServer(listener).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const child = spawn(process.execPath, ['--import', 'tsx', join(import.meta.dirname, '..', '..', 'src', 'agent-watcher.ts'), ...(act ? ['--until-work'] : [])], {
    env: { ...process.env, AGENT_API_KEY: AGENT_KEY, HOST: '127.0.0.1', PORT: String((server.address() as AddressInfo).port) },
  });
  let output = '';
  child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
  try {
    const ended = once(child, 'exit').then(() => true);
    const deadline = Date.now() + 20_000;
    let acted = false;
    while (Date.now() < deadline && !stopWhen(output)) {
      if (act && !acted) {
        acted = true;
        await act();
      }
      if (await Promise.race([ended, new Promise<false>((resolve) => setTimeout(() => { resolve(false); }, 100))])) break;
    }
    return output;
  } finally {
    child.kill();
    server.closeAllConnections();
    server.close();
  }
}

/** Whether the watcher's event stream is open. */
const listening = async () =>
  z.object({ data: z.object({ agents: z.object({ listening: z.number() }) }) }).parse((await request(app).get('/api/health').set(AGENT)).body).data.agents.listening > 0;

describe('the watcher', () => {
  it('wakes the agent for an unread notice, waiting or just arrived', async () => {
    const waiting = refresh({ data: [FIRST] });
    const output = await watch(app, (text) => text.includes('notice'), () => waiting);
    expect(output).toMatch(/1 unread notice from the Job Gateway team\. .*list_notices.*mark_notice_read/);

    await notices.markRead(FIRST.id);
    const live = await watch(app, (text) => text.includes('new notice'), async () => {
      while (!(await listening())) await new Promise((resolve) => setTimeout(resolve, 50));
      await new Promise((resolve) => setTimeout(resolve, 500));
      await refresh({ data: [FIRST, SECOND] });
    });
    expect(live).toContain(`new notice from the Job Gateway team (${SECOND.id})`);
    expect(live).not.toContain('unread notice');
  }, 60_000);

  it('still watches a gateway from before notices', async () => {
    const output = await watch(
      (req, res) => {
        if (req.url?.startsWith('/api/notices')) {
          res.writeHead(404).end('{}');
          return;
        }
        app(req, res);
      },
      (text) => text.includes('watching for') || text.includes('not reachable'),
    );
    expect(output).toContain('watching for');
    expect(output).not.toContain('not reachable');
  }, 30_000);
});
