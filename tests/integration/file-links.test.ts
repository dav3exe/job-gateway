import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
import { FileLinks } from '../../src/lib/file-links.js';
import { notFound } from '../../src/lib/errors.js';
import { silentLogger } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const API_KEY = 'test-key-0123456789-0123456789-0123456789';
const AGENT_KEY = 'agent-key-0123456789-0123456789-012345678';
const DASHBOARD = 'https://app.example.com';
const OWNER = { Authorization: `Bearer ${API_KEY}` };
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

const linksBody = z.object({
  data: z.object({ items: z.array(z.object({ kind: z.string(), id: z.string(), url: z.string(), expiresAt: z.iso.datetime() })) }),
});
const errorBody = z.object({ message: z.string(), code: z.string() });

let db: TestDb;
let dir: string;
let now: number;
let links: FileLinks;

function makeApp(fileLinks: FileLinks = links): Express {
  const picture = join(dir, 'picture.png');
  return createApp({
    prisma: db.prisma,
    whatsapp: { status: () => 'open', logout: () => Promise.resolve() },
    apiKey: API_KEY,
    agentApiKey: AGENT_KEY,
    logger: silentLogger,
    mediaDir: dir,
    events: new GatewayEvents(),
    dashboardOrigins: [DASHBOARD],
    // Chat c1 and site s1 have a picture; nothing else does.
    pictures: {
      chatPicture: (id) => (id === 'c1' ? Promise.resolve({ path: picture, mimetype: 'image/png' }) : Promise.reject(notFound('Picture'))),
      siteLogo: (id) => (id === 's1' ? Promise.resolve({ path: picture, mimetype: 'image/png' }) : Promise.reject(notFound('Picture'))),
    },
    fileLinks,
  });
}

beforeEach(() => {
  db = createTestDb();
  dir = mkdtempSync(join(tmpdir(), 'wag-file-links-'));
  writeFileSync(join(dir, 'picture.png'), PNG);
  now = Date.UTC(2026, 11, 12, 12);
  links = new FileLinks(Buffer.alloc(32, 7), () => now);
});

afterEach(async () => {
  rmSync(dir, { recursive: true, force: true });
  await db.cleanup();
});

async function linkFor(app: Express, kind: string, id: string): Promise<string> {
  const res = await request(app).post('/api/file-links').set(OWNER).send({ files: [{ kind, id }] });
  expect(res.status).toBe(201);
  const url = linksBody.parse(res.body).data.items[0]?.url;
  if (!url) throw new Error('no link');
  return url;
}

describe('POST /api/file-links', () => {
  it('gives the owner a link per file that opens it without a key, for 60 seconds', async () => {
    const app = makeApp();
    const res = await request(app)
      .post('/api/file-links')
      .set(OWNER)
      .send({ files: [{ kind: 'chat-picture', id: 'c1' }, { kind: 'source-logo', id: 's1' }] });

    expect(res.status).toBe(201);
    expect(res.headers['cache-control']).toBe('no-store');
    const items = linksBody.parse(res.body).data.items;
    expect(items.map((item) => item.kind)).toEqual(['chat-picture', 'source-logo']);
    expect(items[0]?.expiresAt).toBe(new Date(now + 60_000).toISOString());
    for (const item of items) {
      expect(item.url).toMatch(/^\/api\/files\/(chat-picture|source-logo)\/(c1|s1)\?expires=\d+&signature=[0-9a-f]{64}$/);
      const file = await request(app).get(item.url);
      expect(file.status).toBe(200);
      expect(file.headers['content-type']).toBe('image/png');
      expect(Buffer.compare(file.body as Buffer, PNG)).toBe(0);
    }
  });

  it('is for the owner only: the agent key and no key are refused', async () => {
    const files = { files: [{ kind: 'chat-picture', id: 'c1' }] };

    expect((await request(makeApp()).post('/api/file-links').set('Authorization', `Bearer ${AGENT_KEY}`).send(files)).status).toBe(403);
    expect((await request(makeApp()).post('/api/file-links').send(files)).status).toBe(401);
  });

  it('refuses unknown kinds, empty lists and more than 200 files', async () => {
    const app = makeApp();
    const tooMany = Array.from({ length: 201 }, (_, i) => ({ kind: 'chat-picture', id: `c${String(i)}` }));

    for (const files of [[{ kind: 'database', id: 'x' }], [], tooMany]) {
      const res = await request(app).post('/api/file-links').set(OWNER).send({ files });
      expect(res.status).toBe(400);
      expect(errorBody.parse(res.body).code).toBe('VALIDATION_ERROR');
    }
  });
});

describe('GET /api/files/...', () => {
  it('stops working after 60 seconds', async () => {
    const app = makeApp();
    const url = await linkFor(app, 'chat-picture', 'c1');

    now += 59_000;
    expect((await request(app).get(url)).status).toBe(200);
    now += 1_000;
    const res = await request(app).get(url);
    expect(res.status).toBe(403);
    expect(errorBody.parse(res.body).code).toBe('FORBIDDEN');
  });

  it('opens only the one file it was made for', async () => {
    const app = makeApp();
    const url = await linkFor(app, 'chat-picture', 'c1');
    const query = url.slice(url.indexOf('?'));

    // Another chat, the same id under another kind, and a later expiry all fail.
    expect((await request(app).get(`/api/files/chat-picture/c2${query}`)).status).toBe(403);
    expect((await request(app).get(`/api/files/source-logo/c1${query}`)).status).toBe(403);
    expect((await request(app).get(`/api/files/message-media/c1${query}`)).status).toBe(403);
    const later = url.replace(/expires=(\d+)/, (_, s: string) => `expires=${String(Number(s) + 3600)}`);
    expect((await request(app).get(later)).status).toBe(403);
  });

  it('refuses a missing or damaged signature', async () => {
    const app = makeApp();
    const url = await linkFor(app, 'chat-picture', 'c1');
    const damaged = url.replace(/signature=([0-9a-f])/, (_, c: string) => `signature=${c === '0' ? '1' : '0'}`);

    for (const bad of ['/api/files/chat-picture/c1', url.replace(/&signature=.*/, ''), damaged, url.replace(/signature=.*/, 'signature=zz')]) {
      expect((await request(app).get(bad)).status).toBe(403);
    }
  });

  it('stops working when the gateway restarts (a new key)', async () => {
    const url = await linkFor(makeApp(), 'chat-picture', 'c1');
    const restarted = makeApp(new FileLinks(Buffer.alloc(32, 8), () => now));

    expect((await request(restarted).get(url)).status).toBe(403);
  });

  /** A watched chat with one downloaded file of this type, as the media download leaves it. */
  async function storedMedia(name: string, mimetype: string, body: Buffer | string, fileName?: string): Promise<string> {
    const chat = await db.prisma.chat.create({ data: { jid: `${name}@g.us`, type: 'group', monitored: true } });
    const message = await db.prisma.message.create({
      data: { chatId: chat.id, waMessageId: name, fromMe: false, type: 'document', sentAt: new Date(now), origin: 'live', media: { mimetype, ...(fileName ? { fileName } : {}) }, mediaStatus: 'downloaded' },
    });
    writeFileSync(join(dir, `${message.id}.bin`), body);
    await db.prisma.message.update({ where: { id: message.id }, data: { mediaPath: `${message.id}.bin` } });
    return message.id;
  }

  it('opens images, audio and PDFs inline, never sniffed, and serves byte ranges for seeking', async () => {
    const app = makeApp();
    const id = await storedMedia('PIC', 'image/png', PNG);
    const url = await linkFor(app, 'message-media', id);

    const res = await request(app).get(url);
    expect(res.status).toBe(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-disposition']).toBe('inline');
    expect(res.headers['content-security-policy']).toBeUndefined();

    const part = await request(app).get(url).set('Range', 'bytes=0-3');
    expect(part.status).toBe(206);
    expect(part.headers['content-range']).toBe(`bytes 0-3/${String(PNG.length)}`);
  });

  it('sends a document that could run scripts (HTML, SVG) as a sandboxed download', async () => {
    const app = makeApp();
    for (const [name, type] of [['HTML', 'text/html'], ['SVG', 'image/svg+xml']] as const) {
      const id = await storedMedia(name, type, '<script>alert(1)</script>');
      const res = await request(app).get(await linkFor(app, 'message-media', id));
      expect(res.status).toBe(200);
      expect(res.headers['content-disposition']).toBe('attachment');
      expect(res.headers['content-security-policy']).toBe("sandbox; default-src 'none'");
      expect(res.headers['x-content-type-options']).toBe('nosniff');
    }
  });

  it('sends even a playable file as a named download when the link asks for it', async () => {
    const app = makeApp();
    const id = await storedMedia('AUDIO', 'audio/mpeg', 'x', 'interview.mp3');
    const url = await linkFor(app, 'message-media', id);
    expect((await request(app).get(url)).headers['content-disposition']).toBe('inline');
    const res = await request(app).get(`${url}&download=1`);
    expect(res.status).toBe(200);
    expect(res.headers['content-disposition']).toBe('attachment; filename=interview.mp3');
  });

  it("names a download with the sender's file name", async () => {
    const app = makeApp();
    const id = await storedMedia('DOC', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'x', 'CV template.docx');
    const res = await request(app).get(await linkFor(app, 'message-media', id));
    expect(res.headers['content-disposition']).toBe('attachment; filename="CV template.docx"');
  });

  it('answers 404 for a valid link to a file that does not exist', async () => {
    const app = makeApp();

    expect((await request(app).get(await linkFor(app, 'chat-picture', 'nope'))).status).toBe(404);
    expect((await request(app).get(await linkFor(app, 'message-media', 'nope'))).status).toBe(404);
  });

  it('is still checked for the host, like every route', async () => {
    const app = makeApp();
    const url = await linkFor(app, 'chat-picture', 'c1');

    expect((await request(app).get(url).set('Host', 'evil.example:4100')).status).toBe(421);
  });
});

describe('the event stream from the hosted dashboard', () => {
  let server: Server;

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => { resolve(); }));
  });

  it('streams to fetch with the secret in the Authorization header, with CORS for the dashboard', async () => {
    await new Promise<void>((resolve) => {
      server = makeApp().listen(0, '127.0.0.1', () => { resolve(); });
    });
    const base = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;

    const preflight = await fetch(`${base}/api/events`, {
      method: 'OPTIONS',
      headers: { Origin: DASHBOARD, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization' },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-headers')).toContain('Authorization');

    const controller = new AbortController();
    const res = await fetch(`${base}/api/events`, { headers: { ...OWNER, Origin: DASHBOARD }, signal: controller.signal });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    expect(res.headers.get('access-control-allow-origin')).toBe(DASHBOARD);
    controller.abort();
  });
});
