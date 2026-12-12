import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { GatewayEvents } from '../../src/lib/events.js';
import { IngestService } from '../../src/services/ingest.service.js';
import { PairingService } from '../../src/services/pairing.service.js';
import { normalizeMessage } from '../../src/whatsapp/normalize.js';
import { silentLogger, syntheticMessage } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

/**
 * Any website can make a browser send a simple GET to the gateway without asking first (it just cannot
 * read the answer), so a GET must never change anything. This calls every GET route in the router with
 * the owner key and checks that no table changed.
 */

const API_KEY = 'test-key-0123456789-0123456789-0123456789';
const AUTH = { Authorization: `Bearer ${API_KEY}` };
const GROUP = '934ac5b5@g.us';

/** Every GET path in the router, read from its source so a new route is covered without editing this test. */
function getRoutes(): string[] {
  const source = readFileSync(join(import.meta.dirname, '..', '..', 'src', 'routes', 'index.ts'), 'utf8');
  return [...source.matchAll(/router\.get\('([^']+)'/g)].map((match) => match[1] ?? '');
}

/** The event stream stays open by design and only counts listeners in memory; events.test.ts covers it. */
const STREAMING = new Set(['/events']);
/** Routes whose service this test leaves out (email inboxes; their list and get only read, see email-account.service.ts). */
const UNWIRED = new Set(['/email-accounts', '/email-accounts/:id']);

let db: TestDb;
let app: Express;

async function snapshot(): Promise<string> {
  const tables = await db.prisma.$queryRawUnsafe<{ name: string }[]>(
    "select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name != '_prisma_migrations' order by name",
  );
  const dump: Record<string, unknown> = {};
  for (const { name } of tables) dump[name] = await db.prisma.$queryRawUnsafe(`select * from "${name}" order by rowid`);
  return JSON.stringify(dump, (_key, value: unknown) => (typeof value === 'bigint' ? value.toString() : value));
}

beforeEach(async () => {
  db = createTestDb();
  const ingest = new IngestService(db.prisma, { targetGroupName: 'reerac', selfMarker: 'testing 1 2 3' }, silentLogger);
  await ingest.upsertChats([{ jid: GROUP, type: 'group', name: 'Reerac Group 5' }]);
  const result = normalizeMessage(
    syntheticMessage({ remoteJid: GROUP, id: 'G1', participant: 'd71bc964@lid', timestamp: 1_764_684_000, message: { conversation: 'Backend Developer at Acme. Apply: https://acme.example/jobs/1' } }),
  );
  if (!result.ok) throw new Error(result.reason);
  await ingest.ingest([result.event], 'live');
  app = createApp({
    prisma: db.prisma,
    whatsapp: { status: () => 'open', logout: () => Promise.resolve() },
    apiKey: API_KEY,
    logger: silentLogger,
    mediaDir: join(tmpdir(), 'wag-get-read-only-unused'),
    events: new GatewayEvents(),
    pairing: new PairingService(db.prisma, silentLogger, { showCode: () => undefined }),
  });
});

afterEach(async () => {
  await db.cleanup();
});

describe('GET routes are read-only', () => {
  it('finds the GET routes in the router', () => {
    expect(getRoutes().length).toBeGreaterThan(20);
  });

  it('changes no table when every GET route is called', async () => {
    // Records for the :id routes, created before the snapshot.
    const chat = await db.prisma.chat.findUniqueOrThrow({ where: { jid: GROUP } });
    const message = await db.prisma.message.findFirstOrThrow();
    const job = await request(app)
      .post('/api/jobs')
      .set(AUTH)
      .send({ url: 'https://example.com/jobs/1', title: 'Backend developer', description: 'Build and run the API for a hiring product.' });
    const source = await request(app).post('/api/sources').set(AUTH).send({ url: 'https://jobs.example.com' });
    expect([job.status, source.status]).toEqual([201, 201]);
    const ids: Record<string, string> = {
      chats: chat.id,
      messages: message.id,
      jobs: (job.body as { data: { id: string } }).data.id,
      sources: (source.body as { data: { id: string } }).data.id,
      'email-accounts': 'missing',
      dictation: 'missing',
    };

    const before = await snapshot();
    const called: string[] = [];
    for (const route of getRoutes().filter((path) => !STREAMING.has(path))) {
      const resource = route.split('/')[1] ?? '';
      const path = route.replace(':id', ids[resource] ?? 'missing');
      const res = await request(app).get(`/api${path}`).set(AUTH);
      called.push(`${path} ${String(res.status)}`);
      // A 503 would skip the route's real work, so only routes whose service this app leaves out may answer it.
      if (UNWIRED.has(route)) expect(res.status, `GET ${path}`).toBe(503);
      else expect(res.status, `GET ${path}`).toBeLessThan(500);
    }
    const after = await snapshot();

    expect(called.length).toBeGreaterThan(20);
    expect(after).toBe(before);
  });
});
