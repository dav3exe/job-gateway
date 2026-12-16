import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { GatewayEvents } from '../../src/lib/events.js';
import { PictureService, type PictureSources } from '../../src/services/picture.service.js';
import { silentLogger } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const OWNER_KEY = 'owner-key-0123456789-0123456789-0123456789';
const AGENT_KEY = 'agent-key-0123456789-0123456789-0123456789';
const OWNER = { Authorization: `Bearer ${OWNER_KEY}` };
const AGENT = { Authorization: `Bearer ${AGENT_KEY}` };

/** Synthetic picture bytes: only the first bytes matter to the type check. */
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const PNG_2 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 9, 9]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');

const errorBody = z.object({ message: z.string(), code: z.string() });
const chatBody = z.object({ data: z.object({ hasPicture: z.boolean(), pictureUpdatedAt: z.string().nullable() }) });
const sourceBody = z.object({ data: z.object({ hasLogo: z.boolean(), logoUpdatedAt: z.string().nullable() }) });

let db: TestDb;
let dir: string;
let app: Express;
/** What the fake apps and sites answer, per chat jid or site url; an Error means "cannot reach it now". */
let answers: Map<string, Buffer | null | Error>;
let pictures: PictureService;

const fakeSources: PictureSources = {
  chatPicture: (chat) => answer(chat.jid),
  siteLogo: (url) => answer(url),
};

function answer(key: string): Promise<Buffer | null> {
  const value = answers.get(key);
  if (value instanceof Error) return Promise.reject(value);
  return Promise.resolve(value ?? null);
}

beforeEach(() => {
  db = createTestDb();
  dir = mkdtempSync(join(tmpdir(), 'wag-pictures-'));
  answers = new Map();
  pictures = new PictureService(db.prisma, fakeSources, { dir, logger: silentLogger, gapMs: 0 });
  app = createApp({
    prisma: db.prisma,
    whatsapp: { status: () => 'open', logout: () => Promise.resolve() },
    apiKey: OWNER_KEY,
    agentApiKey: AGENT_KEY,
    logger: silentLogger,
    mediaDir: join(dir, 'media-unused'),
    events: new GatewayEvents(),
    pictures,
  });
});

afterEach(async () => {
  await db.cleanup();
  rmSync(dir, { recursive: true, force: true });
});

async function watchedChat(jid: string, monitored = true) {
  return db.prisma.chat.create({ data: { jid, type: 'group', name: 'Lagos Tech Jobs', monitored } });
}

describe('chat pictures', () => {
  it('saves a watched chat\'s picture and serves it to the owner only, with its type and a short private cache', async () => {
    const chat = await watchedChat('5a1e0c44@g.us');
    answers.set(chat.jid, PNG);

    expect(await pictures.refreshDue()).toEqual({ checked: 1, failed: 0 });

    const dto = chatBody.parse((await request(app).get(`/api/chats/${chat.id}`).set(AGENT)).body).data;
    expect(dto.hasPicture).toBe(true);
    expect(dto.pictureUpdatedAt).not.toBeNull();
    const owner = await request(app).get(`/api/chats/${chat.id}/picture`).set(OWNER).buffer(true);
    expect(owner.status).toBe(200);
    expect(owner.headers['content-type']).toBe('image/png');
    expect(owner.headers['cache-control']).toBe('private, max-age=300');
    expect(owner.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.from(owner.body as Buffer)).toEqual(PNG);
    const agent = await request(app).get(`/api/chats/${chat.id}/picture`).set(AGENT);
    expect(agent.status).toBe(403);
  });

  it('answers 404 for a chat with no picture, a picture that is not a real image, and an unknown chat', async () => {
    const none = await watchedChat('a1@g.us');
    const svg = await watchedChat('a2@g.us');
    answers.set(svg.jid, SVG);
    await pictures.refreshDue();

    for (const id of [none.id, svg.id, 'cmxunknown0000000000000']) {
      const res = await request(app).get(`/api/chats/${id}/picture`).set(OWNER);
      expect(res.status).toBe(404);
      expect(errorBody.parse(res.body).code).toBe('NOT_FOUND');
    }
    expect(readdirSync(join(dir, 'chats'))).toEqual([]);
  });

  it('never fetches a picture for an unwatched chat, and removes it once the chat is unwatched', async () => {
    const quiet = await watchedChat('b1@g.us', false);
    const chat = await watchedChat('b2@g.us');
    answers.set(quiet.jid, PNG);
    answers.set(chat.jid, PNG);
    await pictures.refreshDue();
    expect(readdirSync(join(dir, 'chats'))).toEqual([`${chat.id}.png`]);

    await request(app).patch(`/api/chats/${chat.id}`).set(OWNER).send({ monitored: false });
    expect((await request(app).get(`/api/chats/${chat.id}/picture`).set(OWNER)).status).toBe(404);
    await pictures.refreshDue();

    expect(readdirSync(join(dir, 'chats'))).toEqual([]);
    expect(await db.prisma.chat.findUniqueOrThrow({ where: { id: chat.id } })).toMatchObject({ picturePath: null, pictureCheckedAt: null });
  });

  it('keeps the saved picture when the app cannot be reached, and asks again next time', async () => {
    const chat = await watchedChat('c1@g.us');
    answers.set(chat.jid, PNG);
    await pictures.refreshDue(new Date('2026-12-01T10:00:00Z'));
    answers.set(chat.jid, new Error('WhatsApp is not connected.'));

    expect(await pictures.refreshDue(new Date('2026-12-03T10:00:00Z'))).toEqual({ checked: 0, failed: 1 });

    const row = await db.prisma.chat.findUniqueOrThrow({ where: { id: chat.id } });
    expect(row.picturePath).toBe(`${chat.id}.png`);
    expect(existsSync(join(dir, 'chats', `${chat.id}.png`))).toBe(true);
    // Due again an hour later, not on every run.
    expect(await pictures.refreshDue(new Date('2026-12-03T10:30:00Z'))).toEqual({ checked: 0, failed: 0 });
    answers.set(chat.jid, PNG_2);
    expect(await pictures.refreshDue(new Date('2026-12-03T11:01:00Z'))).toEqual({ checked: 1, failed: 0 });
  });

  it('does not let chats that keep failing take every place in later runs', async () => {
    pictures = new PictureService(db.prisma, fakeSources, { dir, logger: silentLogger, gapMs: 0, perRun: 1 });
    const failing = await watchedChat('tg:-1001');
    const waiting = await watchedChat('e2@g.us');
    answers.set(failing.jid, new Error('Telegram is not enabled.'));
    answers.set(waiting.jid, PNG);

    expect(await pictures.refreshDue(new Date('2026-12-03T10:00:00Z'))).toEqual({ checked: 0, failed: 1 });
    expect(await pictures.refreshDue(new Date('2026-12-03T10:15:00Z'))).toEqual({ checked: 1, failed: 0 });

    expect((await db.prisma.chat.findUniqueOrThrow({ where: { id: waiting.id } })).picturePath).toBe(`${waiting.id}.png`);
  });

  it('asks again only once a day has passed, and moves the updated time only when the picture changed', async () => {
    const chat = await watchedChat('d1@g.us');
    answers.set(chat.jid, PNG);
    await pictures.refreshDue(new Date('2026-12-01T10:00:00Z'));
    expect(await pictures.refreshDue(new Date('2026-12-01T20:00:00Z'))).toEqual({ checked: 0, failed: 0 });

    await pictures.refreshDue(new Date('2026-12-02T11:00:00Z'));
    let row = await db.prisma.chat.findUniqueOrThrow({ where: { id: chat.id } });
    expect(row.pictureUpdatedAt?.toISOString()).toBe('2026-12-01T10:00:00.000Z');

    answers.set(chat.jid, JPEG);
    await pictures.refreshDue(new Date('2026-12-03T12:00:00Z'));
    row = await db.prisma.chat.findUniqueOrThrow({ where: { id: chat.id } });
    expect(row).toMatchObject({ picturePath: `${chat.id}.jpg` });
    expect(row.pictureUpdatedAt?.toISOString()).toBe('2026-12-03T12:00:00.000Z');
    expect(readdirSync(join(dir, 'chats'))).toEqual([`${chat.id}.jpg`]);

    answers.set(chat.jid, PNG_2);
    await pictures.refreshDue(new Date('2026-12-04T13:00:00Z'));
    row = await db.prisma.chat.findUniqueOrThrow({ where: { id: chat.id } });
    expect(row.pictureUpdatedAt?.toISOString()).toBe('2026-12-04T13:00:00.000Z');

    answers.set(chat.jid, null);
    await pictures.refreshDue(new Date('2026-12-05T14:00:00Z'));
    row = await db.prisma.chat.findUniqueOrThrow({ where: { id: chat.id } });
    expect(row).toMatchObject({ picturePath: null });
    expect(readdirSync(join(dir, 'chats'))).toEqual([]);
  });
});

describe('site logos', () => {
  it('saves a site\'s logo and serves it to the owner only; a removed site\'s file goes', async () => {
    const site = await db.prisma.source.create({ data: { url: 'https://jobs.example/', name: 'jobs.example', createdBy: 'owner' } });
    answers.set(site.url, JPEG);
    await pictures.refreshDue();

    expect(sourceBody.parse((await request(app).get(`/api/sources/${site.id}`).set(AGENT)).body).data.hasLogo).toBe(true);
    const owner = await request(app).get(`/api/sources/${site.id}/logo`).set(OWNER);
    expect(owner.status).toBe(200);
    expect(owner.headers['content-type']).toBe('image/jpeg');
    expect((await request(app).get(`/api/sources/${site.id}/logo`).set(AGENT)).status).toBe(403);

    expect((await request(app).delete(`/api/sources/${site.id}`).set(OWNER)).status).toBe(204);
    await pictures.refreshDue();
    expect(readdirSync(join(dir, 'sites'))).toEqual([]);
  });

  it('says a site without a logo has none, so the dashboard shows the globe', async () => {
    const site = await db.prisma.source.create({ data: { url: 'https://plain.example/', name: 'plain.example', createdBy: 'agent' } });
    await pictures.refreshDue();

    expect(sourceBody.parse((await request(app).get(`/api/sources/${site.id}`).set(AGENT)).body).data).toEqual({ hasLogo: false, logoUpdatedAt: null });
    expect((await request(app).get(`/api/sources/${site.id}/logo`).set(OWNER)).status).toBe(404);
  });
});
