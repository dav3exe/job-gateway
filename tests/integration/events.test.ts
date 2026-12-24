import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { GatewayEvents } from '../../src/lib/events.js';
import { IngestService } from '../../src/services/ingest.service.js';
import { JobService } from '../../src/services/job.service.js';
import { normalizeMessage } from '../../src/whatsapp/normalize.js';
import { silentLogger, syntheticMessage } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const API_KEY = 'test-key-0123456789-0123456789-0123456789';
const AGENT_KEY = 'agent-key-0123456789-0123456789-01234567';
const GROUP = '934ac5b5@g.us';

let db: TestDb;
let events: GatewayEvents;
let server: Server;
let baseUrl: string;

beforeEach(async () => {
  db = createTestDb();
  events = new GatewayEvents();
  const app = createApp({
    prisma: db.prisma,
    whatsapp: { status: () => 'open', logout: () => Promise.resolve() },
    apiKey: API_KEY,
    agentApiKey: AGENT_KEY,
    logger: silentLogger,
    mediaDir: 'unused',
    events,
  });
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      resolve();
    });
  });
  baseUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => { resolve(); }));
  await db.cleanup();
});

/** Reads the stream until `predicate` matches the text received so far, or times out. */
async function readUntil(body: ReadableStream<Uint8Array>, predicate: (text: string) => boolean): Promise<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  const deadline = Date.now() + 5_000;
  while (!predicate(text) && Date.now() < deadline) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value);
  }
  await reader.cancel();
  return text;
}

describe('GET /api/events', () => {
  it('rejects a request without the API key', async () => {
    const res = await fetch(`${baseUrl}/api/events`);

    expect(res.status).toBe(401);
  });

  it('streams message.stored and job.created when a job post arrives, with ids only', async () => {
    const res = await fetch(`${baseUrl}/api/events`, { headers: { Authorization: `Bearer ${API_KEY}` } });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    if (!res.body) throw new Error('no stream body');

    const ingest = new IngestService(db.prisma, { targetGroupName: 'reerac', selfMarker: 'x' }, silentLogger, { events });
    await ingest.upsertChats([{ jid: GROUP, type: 'group', name: 'Reerac Group 5' }]);
    const post = normalizeMessage(
      syntheticMessage({
        remoteJid: GROUP,
        id: 'JOB1',
        participant: 'd71bc964@lid',
        message: { conversation: 'We are hiring a Backend Developer, 2 years experience. Apply: https://acme.example/jobs/1' },
      }),
    );
    if (!post.ok) throw new Error(post.reason);
    const received = readUntil(res.body, (text) => text.includes('event: job.created'));
    await ingest.ingest([post.event], 'live');
    await new JobService(db.prisma, silentLogger, events).detectNew();

    const text = await received;
    expect(text).toContain('event: message.stored');
    expect(text).toContain('event: job.created');
    const jobLine = text.split('\n').find((line, index, lines) => lines[index - 1] === 'event: job.created');
    const payload: unknown = JSON.parse((jobLine ?? '').replace(/^data: /, ''));
    expect(payload).toMatchObject({ source: 'job_source' });
    expect(text).not.toContain('Backend Developer');
  });

  it('keeps room for an agent stream when dashboard tabs have used up their own streams', async () => {
    const open = (key: string) => fetch(`${baseUrl}/api/events`, { headers: { Authorization: `Bearer ${key}` } });
    const tabs = await Promise.all(Array.from({ length: 10 }, () => open(API_KEY)));
    expect(tabs.map((res) => res.status)).toEqual(Array.from({ length: 10 }, () => 200));

    expect((await open(API_KEY)).status).toBe(503);
    expect((await open(AGENT_KEY)).status).toBe(200);
  });
});
