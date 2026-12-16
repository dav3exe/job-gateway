import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { GatewayEvents } from '../../src/lib/events.js';
import { RetentionService } from '../../src/services/retention.service.js';
import { NEW_INSTALL_RETENTION_DAYS, RetentionSettingsService } from '../../src/services/retention-settings.service.js';
import { silentLogger } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const OWNER_KEY = 'owner-key-0123456789-0123456789-0123456789';
const AGENT_KEY = 'agent-key-0123456789-0123456789-0123456789';
const OWNER = { Authorization: `Bearer ${OWNER_KEY}` };
const AGENT = { Authorization: `Bearer ${AGENT_KEY}` };
const DAY_MS = 86_400_000;

const statusBody = z.object({
  data: z.object({
    days: z.number(),
    source: z.enum(['dashboard', 'env']),
    choices: z.array(z.number()),
    keepsJobStatuses: z.array(z.string()),
    lastSweep: z.object({ at: z.string(), messages: z.number(), files: z.number() }).nullable(),
    nextSweepAt: z.string().nullable(),
    running: z.boolean(),
  }),
});
const previewBody = z.object({ data: z.object({ messages: z.number(), files: z.number() }) });
const errorBody = z.object({ message: z.string(), code: z.string() });

let db: TestDb;
let mediaDir: string;

function settings(envDays = 0) {
  return new RetentionSettingsService(db.prisma, new RetentionService(db.prisma, mediaDir, silentLogger), envDays, silentLogger);
}

function appWith(retention: RetentionSettingsService): Express {
  return createApp({
    prisma: db.prisma,
    whatsapp: { status: () => 'open', logout: () => Promise.resolve() },
    apiKey: OWNER_KEY,
    agentApiKey: AGENT_KEY,
    logger: silentLogger,
    mediaDir,
    events: new GatewayEvents(),
    retention,
  });
}

/** One chat with messages of the given ages (days); a message may carry a job in some status, or a media file. */
async function seed(rows: { id: string; daysAgo: number; jobStatus?: string; file?: string }[]) {
  const chat = await db.prisma.chat.create({ data: { jid: 'retention@g.us', type: 'group', monitored: true } });
  for (const row of rows) {
    const message = await db.prisma.message.create({
      data: {
        chatId: chat.id,
        waMessageId: row.id,
        fromMe: false,
        type: row.file ? 'image' : 'text',
        text: row.id,
        sentAt: new Date(Date.now() - row.daysAgo * DAY_MS),
        origin: 'live',
        ...(row.file ? { mediaPath: row.file } : {}),
      },
    });
    if (row.file) writeFileSync(join(mediaDir, row.file), 'x');
    if (row.jobStatus) await db.prisma.jobPost.create({ data: { messageId: message.id, status: row.jobStatus, dedupeKey: `test:${row.id}` } });
  }
}

const remaining = async () => (await db.prisma.message.findMany({ select: { waMessageId: true } })).map((m) => m.waMessageId).sort();

beforeEach(() => {
  db = createTestDb();
  mediaDir = mkdtempSync(join(tmpdir(), 'wag-retention-settings-'));
});

afterEach(async () => {
  await db.cleanup();
  rmSync(mediaDir, { recursive: true, force: true });
});

describe('where the window comes from', () => {
  it('starts a new install at 90 days', async () => {
    const retention = settings();
    await retention.init();
    const status = await retention.get();
    expect(status.days).toBe(NEW_INSTALL_RETENTION_DAYS);
    expect(status.source).toBe('dashboard');
    expect(status.nextSweepAt).not.toBeNull();
  });

  it('follows RETENTION_DAYS on a new install that sets it, until the owner chooses', async () => {
    const retention = settings(14);
    await retention.init();
    expect(await retention.get()).toMatchObject({ days: 14, source: 'env' });
    await retention.set(365);
    expect(await retention.get()).toMatchObject({ days: 365, source: 'dashboard' });
  });

  it('keeps an existing gateway (row made by the migration, no choice) as it was: never delete', async () => {
    await db.prisma.gatewaySetting.create({ data: { id: 'self' } });
    const retention = settings();
    await retention.init();
    const status = await retention.get();
    expect(status).toMatchObject({ days: 0, source: 'env', nextSweepAt: null });
  });
});

describe('the clean-up', () => {
  it('previews exactly what it then deletes, and keeps chats and the posts of acted-on jobs', async () => {
    await seed([
      { id: 'old-plain', daysAgo: 40 },
      { id: 'old-file', daysAgo: 40, file: 'old.jpg' },
      { id: 'old-skipped', daysAgo: 40, jobStatus: 'skipped' },
      { id: 'old-shortlisted', daysAgo: 40, jobStatus: 'shortlisted' },
      { id: 'old-applied', daysAgo: 40, jobStatus: 'applied' },
      { id: 'old-contacted', daysAgo: 40, jobStatus: 'contacted' },
      { id: 'old-replied', daysAgo: 40, jobStatus: 'replied' },
      { id: 'recent', daysAgo: 5 },
    ]);
    const retention = settings();
    const app = appWith(retention);

    const preview = previewBody.parse((await request(app).get('/api/settings/retention/preview?days=30').set(OWNER).expect(200)).body);
    expect(preview.data).toEqual({ messages: 3, files: 1 });

    const saved = statusBody.parse((await request(app).put('/api/settings/retention').set(OWNER).send({ days: 30 }).expect(200)).body);
    expect(saved.data.days).toBe(30);
    expect(saved.data.lastSweep).toMatchObject({ messages: 3, files: 1 });
    expect(await remaining()).toEqual(['old-applied', 'old-contacted', 'old-replied', 'old-shortlisted', 'recent']);
    expect(existsSync(join(mediaDir, 'old.jpg'))).toBe(false);
    expect(await db.prisma.chat.count()).toBe(1);
  });

  it('deletes nothing when set to never delete, and Clean now says so', async () => {
    await seed([{ id: 'ancient', daysAgo: 3000 }]);
    const app = appWith(settings());
    const saved = statusBody.parse((await request(app).put('/api/settings/retention').set(OWNER).send({ days: 0 }).expect(200)).body);
    expect(saved.data).toMatchObject({ days: 0, nextSweepAt: null, lastSweep: null });
    errorBody.parse((await request(app).post('/api/settings/retention/run').set(OWNER).expect(409)).body);
    expect(await remaining()).toEqual(['ancient']);
  });

  it('runs one clean-up at a time', async () => {
    await seed([{ id: 'old', daysAgo: 200 }]);
    const retention = settings();
    await retention.init();
    const app = appWith(retention);
    const [first, second] = await Promise.all([
      request(app).post('/api/settings/retention/run').set(OWNER),
      request(app).post('/api/settings/retention/run').set(OWNER),
    ]);
    expect([first.status, second.status].sort()).toEqual([200, 409]);
  });

  it('runs when due on the schedule, and not again within the day', async () => {
    await seed([{ id: 'old', daysAgo: 200 }]);
    const retention = settings();
    await retention.init();
    await retention.sweepIfDue();
    expect(await remaining()).toEqual([]);
    const first = (await retention.get()).lastSweep;
    await retention.sweepIfDue();
    expect((await retention.get()).lastSweep).toEqual(first);
  });
});

describe('who may change it', () => {
  it('is the owner only', async () => {
    const app = appWith(settings());
    await request(app).get('/api/settings/retention').set(AGENT).expect(403);
    await request(app).put('/api/settings/retention').set(AGENT).send({ days: 30 }).expect(403);
    await request(app).post('/api/settings/retention/run').set(AGENT).expect(403);
  });

  it('accepts only the offered windows', async () => {
    const app = appWith(settings());
    for (const body of [{ days: 45 }, { days: '90' }, { days: -1 }, {}, { days: 30, extra: true }]) {
      errorBody.parse((await request(app).put('/api/settings/retention').set(OWNER).send(body).expect(400)).body);
    }
    for (const query of ['', '?days=', '?days=abc', '?days=45']) {
      await request(app).get(`/api/settings/retention/preview${query}`).set(OWNER).expect(400);
    }
  });
});
