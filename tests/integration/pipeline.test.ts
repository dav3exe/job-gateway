import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { GatewayEvents } from '../../src/lib/events.js';
import { openMediaRef, sealMediaRef } from '../../src/lib/media-ref.js';
import type { MediaRef } from '../../src/schemas/normalized-event.schema.js';
import { IngestService } from '../../src/services/ingest.service.js';
import { JobService } from '../../src/services/job.service.js';
import { MediaService } from '../../src/services/media.service.js';
import { createTesseractEngine, OcrService, type OcrEngine } from '../../src/services/ocr.service.js';
import { normalizeMessage } from '../../src/whatsapp/normalize.js';
import { silentLogger, syntheticMessage } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const GROUP = '934ac5b5@g.us';
const SELF = '51779746@lid';
const API_KEY = 'test-key-0123456789-0123456789-0123456789';
const AUTH = { Authorization: `Bearer ${API_KEY}` };
const FLYER = join(import.meta.dirname, '..', 'fixtures', 'synthetic-flyer.png');
const key = randomBytes(32);

let db: TestDb;
let ingest: IngestService;
let mediaDir: string;
let app: Express;

function event(message: Parameters<typeof normalizeMessage>[0]) {
  const result = normalizeMessage(message);
  if (!result.ok) throw new Error(result.reason);
  return result.event;
}

let counter = 0;
function textPost(remoteJid: string, text: string, options: { forwarded?: boolean; id?: string } = {}) {
  counter += 1;
  return event(
    syntheticMessage({
      remoteJid,
      id: options.id ?? `T${String(counter)}`,
      participant: remoteJid === GROUP ? 'd71bc964@lid' : undefined,
      timestamp: 1_764_684_000 + counter,
      message: options.forwarded
        ? { extendedTextMessage: { text, contextInfo: { isForwarded: true } } }
        : { conversation: text },
    }),
  );
}

/** Synthetic image message carrying a (fake) media key, like WhatsApp sends. */
function imagePost(id: string, caption?: string) {
  counter += 1;
  return event(
    syntheticMessage({
      remoteJid: GROUP,
      id,
      participant: 'd71bc964@lid',
      timestamp: 1_764_684_000 + counter,
      message: {
        imageMessage: {
          mimetype: 'image/png',
          mediaKey: new Uint8Array(32).fill(7),
          directPath: '/v/t62.7118-24/fake',
          ...(caption ? { caption } : {}),
        },
      },
    }),
  );
}

/** Fake WhatsApp media server: returns the synthetic flyer for any reference. */
const fakeDownloader = {
  downloads: [] as MediaRef[],
  downloadMedia(ref: MediaRef) {
    this.downloads.push(ref);
    return Promise.resolve(readFileSync(FLYER));
  },
};

let realOcr: OcrEngine;

beforeAll(() => {
  // A folder with no node_modules, like the desktop app's data folder the gateway runs in.
  realOcr = createTesseractEngine(mkdtempSync(join(tmpdir(), 'wag-ocr-root-')));
});

afterAll(async () => {
  await realOcr.close();
});

beforeEach(async () => {
  db = createTestDb();
  mediaDir = mkdtempSync(join(tmpdir(), 'wag-media-'));
  fakeDownloader.downloads = [];
  ingest = new IngestService(db.prisma, { targetGroupName: 'reerac', selfMarker: 'testing 1 2 3' }, silentLogger, {
    sealMediaRef: (ref) => sealMediaRef(ref, key),
  });
  await ingest.upsertChats([{ jid: GROUP, type: 'group', name: 'Reerac Group 5' }]);
  await ingest.seedSelf([SELF]);
  app = createApp({
    prisma: db.prisma,
    whatsapp: { status: () => 'open', logout: () => Promise.resolve() },
    apiKey: API_KEY,
    logger: silentLogger,
    mediaDir,
    events: new GatewayEvents(),
  });
});

afterEach(async () => {
  await db.cleanup();
  rmSync(mediaDir, { recursive: true, force: true });
});

async function runPipeline(ocr: OcrEngine = realOcr) {
  await new MediaService(db.prisma, fakeDownloader, { encryptionKey: key, mediaDir, maxBytes: 1_048_576 }, silentLogger).processPending();
  await new OcrService(db.prisma, ocr, mediaDir, silentLogger).processPending();
  return new JobService(db.prisma, silentLogger).detectNew();
}

describe('media references', () => {
  it('stores the media key encrypted, never in plain text, and opens it again', async () => {
    await ingest.ingest([imagePost('IMG1')], 'live');

    const row = await db.prisma.message.findFirstOrThrow({ where: { waMessageId: 'IMG1' } });
    expect(row.mediaStatus).toBe('pending');
    expect(row.mediaHandle).not.toContain('fake');
    expect(openMediaRef(row.mediaHandle ?? '', key)).toMatchObject({ kind: 'image', directPath: '/v/t62.7118-24/fake' });
  });

  it('attaches a media reference to a message stored earlier without one (resent history)', async () => {
    const plain = new IngestService(db.prisma, { targetGroupName: 'reerac', selfMarker: 'x' }, silentLogger);
    await plain.ingest([imagePost('OLD1')], 'history');

    const stats = await ingest.ingest([imagePost('OLD1')], 'history');

    expect(stats).toMatchObject({ stored: 0, mediaAttached: 1 });
    expect(await db.prisma.message.findFirstOrThrow({ where: { waMessageId: 'OLD1' } })).toMatchObject({
      mediaStatus: 'pending',
    });
  });

  it('keeps but does not queue audio, to avoid downloading voice notes', async () => {
    await ingest.ingest(
      [
        event(
          syntheticMessage({
            remoteJid: SELF,
            id: 'AUD1',
            message: { audioMessage: { mimetype: 'audio/ogg', mediaKey: new Uint8Array(32), directPath: '/a' } },
          }),
        ),
      ],
      'live',
    );

    expect((await db.prisma.message.findFirstOrThrow({ where: { waMessageId: 'AUD1' } })).mediaStatus).toBe('skipped');
  });
});

describe('media download, local OCR and job detection', () => {
  it('reads a flyer image with local OCR and lists it as a job with the email found in the image', async () => {
    await ingest.ingest([imagePost('FLYER1')], 'live');

    const stats = await runPipeline();

    expect(stats.created).toBe(1);
    const message = await db.prisma.message.findFirstOrThrow({ where: { waMessageId: 'FLYER1' } });
    expect(message.mediaStatus).toBe('downloaded');
    expect(message.ocrStatus).toBe('done');
    expect(message.ocrText).toContain('Backend Developer');
    const jobs = z
      .object({ data: z.object({ items: z.array(z.looseObject({ post: z.looseObject({ emails: z.array(z.string()) }) })) }) })
      .parse((await request(app).get('/api/jobs').set(AUTH)).body);
    expect(jobs.data.items[0]?.post.emails).toEqual(['careers@acme-example.com']);
  }, 30_000);

  it('serves the downloaded image to the job session, and 404s for media that is not downloaded', async () => {
    await ingest.ingest([imagePost('FLYER2'), imagePost('FLYER3')], 'live');
    // A download that keeps failing is marked failed after its last try.
    const broken = new MediaService(db.prisma, { downloadMedia: () => Promise.reject(new Error('Gone')) }, { encryptionKey: key, mediaDir, maxBytes: 1_048_576 }, silentLogger);
    for (const minutes of [0, 6, 12]) await broken.processPending(1, Date.now() + minutes * 60_000);
    await new MediaService(db.prisma, fakeDownloader, { encryptionKey: key, mediaDir, maxBytes: 1_048_576 }, silentLogger).processPending();
    const failed = await db.prisma.message.findFirstOrThrow({ where: { mediaStatus: 'failed' } });
    const downloaded = await db.prisma.message.findFirstOrThrow({ where: { mediaStatus: 'downloaded' } });

    const ok = await request(app).get(`/api/messages/${downloaded.id}/media`).set(AUTH);
    const missing = await request(app).get(`/api/messages/${failed.id}/media`).set(AUTH);
    const noKey = await request(app).get(`/api/messages/${downloaded.id}/media`);

    expect(ok.status).toBe(200);
    expect(ok.headers['content-type']).toBe('image/png');
    expect(Buffer.from(ok.body as Buffer).equals(readFileSync(FLYER))).toBe(true);
    expect(failed.mediaError).toBe('Gone');
    expect(missing.status).toBe(404);
    expect(noKey.status).toBe(401);
  });

  it('re-checks an old image post for a job once its media arrives and is read', async () => {
    // Stored before media references were kept: no handle, judged on its (missing) caption.
    const plain = new IngestService(db.prisma, { targetGroupName: 'reerac', selfMarker: 'x' }, silentLogger);
    await plain.ingest([imagePost('LEGACY')], 'history');
    const firstPass = await new JobService(db.prisma, silentLogger).detectNew();
    await ingest.ingest([imagePost('LEGACY')], 'history');

    const secondPass = await runPipeline();

    expect(firstPass).toMatchObject({ created: 0, notJobs: 1 });
    expect(secondPass).toMatchObject({ created: 1 });
  }, 30_000);

  it('leaves WhatsApp files queued while WhatsApp is off, and downloads them once it is back', async () => {
    await ingest.ingest([imagePost('FLYER5')], 'live');
    const refuse = { downloadMedia: () => Promise.reject(new Error('WhatsApp is off')) };
    const off = await new MediaService(db.prisma, refuse, { encryptionKey: key, mediaDir, maxBytes: 1_048_576, canDownload: () => ({ whatsapp: false, telegram: true }) }, silentLogger).processPending();
    expect(off).toEqual({ downloaded: 0, failed: 0 });
    expect((await db.prisma.message.findFirstOrThrow({ where: { waMessageId: 'FLYER5' } })).mediaStatus).toBe('pending');

    await new MediaService(db.prisma, fakeDownloader, { encryptionKey: key, mediaDir, maxBytes: 1_048_576 }, silentLogger).processPending();
    expect((await db.prisma.message.findFirstOrThrow({ where: { waMessageId: 'FLYER5' } })).mediaStatus).toBe('downloaded');
  });

  it('tries a failed download again a few minutes later, and job detection waits for it', async () => {
    await ingest.ingest([imagePost('FLYER6')], 'live');
    let down = true;
    const flaky = { downloadMedia: (ref: MediaRef) => (down ? Promise.reject(new Error('Network blip')) : fakeDownloader.downloadMedia(ref)) };
    const media = new MediaService(db.prisma, flaky, { encryptionKey: key, mediaDir, maxBytes: 1_048_576 }, silentLogger);
    const start = Date.now();

    expect(await media.processPending(10, start)).toEqual({ downloaded: 0, failed: 1 });
    const waiting = await db.prisma.message.findFirstOrThrow({ where: { waMessageId: 'FLYER6' } });
    expect(waiting).toMatchObject({ mediaStatus: 'pending', mediaError: 'try 1: Network blip' });
    // Not again straight away, and the post is not judged without its image.
    expect(await media.processPending(10, start + 60_000)).toEqual({ downloaded: 0, failed: 0 });
    expect(await new JobService(db.prisma, silentLogger).detectNew()).toEqual({ created: 0, duplicates: 0, notJobs: 0 });

    down = false;
    expect(await media.processPending(10, start + 6 * 60_000)).toEqual({ downloaded: 1, failed: 0 });
    expect(await db.prisma.message.findFirstOrThrow({ where: { waMessageId: 'FLYER6' } })).toMatchObject({ mediaStatus: 'downloaded', mediaError: null });
  });

  it('judges a post with its own text while its image download waits to be tried again', async () => {
    await ingest.ingest([imagePost('CAPTIONED1', 'Hiring: Backend Developer, remote. Apply at careers@acme-example.com')], 'live');
    const failing = { downloadMedia: () => Promise.reject(new Error('Network blip')) };
    const media = new MediaService(db.prisma, failing, { encryptionKey: key, mediaDir, maxBytes: 1_048_576 }, silentLogger);

    expect(await media.processPending(10, Date.now())).toEqual({ downloaded: 0, failed: 1 });
    expect(await db.prisma.message.findFirstOrThrow({ where: { waMessageId: 'CAPTIONED1' } })).toMatchObject({ mediaStatus: 'pending', mediaError: 'try 1: Network blip' });
    expect(await new JobService(db.prisma, silentLogger).detectNew()).toMatchObject({ created: 1 });
  });

  it('keeps downloading other media while more than a thousand failed downloads wait to be tried again', async () => {
    await ingest.ingest([imagePost('FLYER7')], 'live');
    const flyer = await db.prisma.message.findFirstOrThrow({ where: { waMessageId: 'FLYER7' } });
    // Newer than the flyer, so they are tried first; with no media reference stored, each one fails.
    await db.prisma.message.createMany({
      data: Array.from({ length: 1_500 }, (_, i) => ({
        chatId: flyer.chatId,
        waMessageId: `BROKEN${String(i)}`,
        fromMe: false,
        type: 'image',
        origin: 'live',
        sentAt: new Date(flyer.sentAt.getTime() + 1_000 + i),
        mediaStatus: 'pending',
      })),
    });
    const media = new MediaService(db.prisma, fakeDownloader, { encryptionKey: key, mediaDir, maxBytes: 1_048_576 }, silentLogger);
    const start = Date.now();
    for (let run = 0; run < 3; run += 1) expect(await media.processPending(500, start)).toEqual({ downloaded: 0, failed: 500 });

    expect(await media.processPending(10, start + 60_000)).toEqual({ downloaded: 1, failed: 0 });
    expect(await db.prisma.message.findFirstOrThrow({ where: { waMessageId: 'FLYER7' } })).toMatchObject({ mediaStatus: 'downloaded' });
  }, 60_000);

  it('waits for OCR before deciding whether an image post is a job', async () => {
    await ingest.ingest([imagePost('FLYER4')], 'live');
    await new MediaService(db.prisma, fakeDownloader, { encryptionKey: key, mediaDir, maxBytes: 1_048_576 }, silentLogger).processPending();

    const beforeOcr = await new JobService(db.prisma, silentLogger).detectNew();

    expect(beforeOcr).toEqual({ created: 0, duplicates: 0, notJobs: 0 });
  });
});

describe('job detection rules', () => {
  const fakeOcr: OcrEngine = { recognize: () => Promise.resolve({ text: '', confidence: 0 }), close: () => Promise.resolve() };

  it('lists group posts and forwarded self posts, ignores chatter and my own notes, and marks reposts as duplicates', async () => {
    const job = 'We are hiring a Backend Developer (Node.js), 2 years experience. Apply: https://acme.example/jobs/1';
    await ingest.ingest(
      [
        textPost(GROUP, job, { id: 'J1' }),
        textPost(GROUP, 'Thank you, is this still open?', { id: 'CHAT' }),
        textPost(GROUP, `${job.toUpperCase()} 🔥`, { id: 'REPOST' }),
        textPost(SELF, 'Forwarded: Data analyst role, remote, send CV to hr@data.example', { id: 'FWD', forwarded: true }),
        textPost(SELF, 'Note to self: I prefer remote backend roles, minimum salary 400k', { id: 'NOTE' }),
      ],
      'live',
    );

    const stats = await runPipeline(fakeOcr);
    const again = await runPipeline(fakeOcr);

    expect(stats).toEqual({ created: 2, duplicates: 1, notJobs: 1 });
    expect(again).toEqual({ created: 0, duplicates: 0, notJobs: 0 });
    const jobs = await db.prisma.jobPost.findMany({ include: { message: true }, orderBy: { createdAt: 'asc' } });
    expect(jobs.map((entry) => [entry.message?.waMessageId, entry.status])).toEqual([
      ['J1', 'new'],
      ['REPOST', 'duplicate'],
      ['FWD', 'new'],
    ]);
    expect(jobs[1]?.duplicateOfId).toBe(jobs[0]?.id);
  });
});

describe('reworded reposts', () => {
  const fakeOcr: OcrEngine = { recognize: () => Promise.resolve({ text: '', confidence: 0 }), close: () => Promise.resolve() };

  it('marks a reworded repost and a post with the same specific apply link as duplicates, but not a different role', async () => {
    await ingest.ingest(
      [
        textPost(GROUP, 'We are hiring a Backend Developer at Acme. Node.js, PostgreSQL, 3 years experience. Lagos or remote. Send CV to hr@acme.example', { id: 'ORIG' }),
        textPost(GROUP, '🔥 Acme is hiring: Backend Developer. Node.js, PostgreSQL, 3 years experience, Lagos or remote. Send your CV to hr@acme.example', { id: 'REWORDED' }),
        textPost(GROUP, 'Data analyst role at Beta, full-time. Apply: https://beta.example/jobs/analyst-77?utm_source=wa', { id: 'LINK1' }),
        textPost(GROUP, 'Beta needs an analyst!! Remote friendly position, apply here https://beta.example/jobs/analyst-77', { id: 'LINK2' }),
        textPost(GROUP, 'Acme is hiring a Product Designer. Figma, user research, 2 years experience. Send CV to hr@acme.example', { id: 'OTHER_ROLE' }),
      ],
      'live',
    );

    await runPipeline(fakeOcr);

    const jobs = await db.prisma.jobPost.findMany({ include: { message: true }, orderBy: { createdAt: 'asc' } });
    expect(Object.fromEntries(jobs.map((job) => [job.message?.waMessageId, job.status]))).toEqual({
      ORIG: 'new',
      REWORDED: 'duplicate',
      LINK1: 'new',
      LINK2: 'duplicate',
      OTHER_ROLE: 'new',
    });
  });
});

describe('jobs API', () => {
  const jobItem = z.looseObject({ id: z.string(), status: z.string(), statusChangedAt: z.string().nullable(), extracted: z.unknown() });
  const jobPage = z.object({ data: z.object({ items: z.array(jobItem), nextCursor: z.string().nullable() }) });
  const fakeOcr: OcrEngine = { recognize: () => Promise.resolve({ text: '', confidence: 0 }), close: () => Promise.resolve() };

  beforeEach(async () => {
    const job = 'We are hiring a Backend Developer (Node.js), 2 years experience. Apply: https://acme.example/jobs/1';
    await ingest.ingest([textPost(GROUP, job, { id: 'J1' }), textPost(GROUP, `${job} `, { id: 'J1-REPOST' })], 'live');
    await runPipeline(fakeOcr);
  });

  it('lists new jobs without duplicates by default, and duplicates on request', async () => {
    const all = jobPage.parse((await request(app).get('/api/jobs').set(AUTH)).body);
    const duplicates = jobPage.parse((await request(app).get('/api/jobs?status=duplicate').set(AUTH)).body);

    expect(all.data.items.map((job) => job.status)).toEqual(['new']);
    expect(duplicates.data.items).toHaveLength(1);
  });

  it('lets the job session mark a job applied with a note and what it extracted', async () => {
    const [job] = jobPage.parse((await request(app).get('/api/jobs?status=new').set(AUTH)).body).data.items;
    if (!job) throw new Error('expected a job');

    const res = await request(app)
      .patch(`/api/jobs/${job.id}`)
      .set(AUTH)
      .send({ status: 'applied', note: 'Applied via site', extracted: { role: 'Backend Developer', remote: true } });
    const remaining = jobPage.parse((await request(app).get('/api/jobs?status=new').set(AUTH)).body);

    expect(res.status).toBe(200);
    const updated = z.object({ data: jobItem }).parse(res.body).data;
    expect(updated).toMatchObject({ status: 'applied', note: 'Applied via site', extracted: { role: 'Backend Developer', remote: true } });
    expect(typeof updated.statusChangedAt).toBe('string');
    expect(remaining.data.items).toEqual([]);
  });

  it('rejects setting "duplicate", unknown fields, oversized notes and unknown jobs', async () => {
    const [job] = jobPage.parse((await request(app).get('/api/jobs').set(AUTH)).body).data.items;
    if (!job) throw new Error('expected a job');

    const responses = await Promise.all([
      request(app).patch(`/api/jobs/${job.id}`).set(AUTH).send({ status: 'duplicate' }),
      request(app).patch(`/api/jobs/${job.id}`).set(AUTH).send({ status: 'applied', userId: 'x' }),
      request(app).patch(`/api/jobs/${job.id}`).set(AUTH).send({ note: 'x'.repeat(2001) }),
    ]);
    const missing = await request(app).patch('/api/jobs/missing').set(AUTH).send({ status: 'skipped' });

    for (const res of responses) expect(res.status).toBe(400);
    expect(missing.status).toBe(404);
  });
});

describe('jobs summary and decided order', () => {
  const fakeOcr: OcrEngine = { recognize: () => Promise.resolve({ text: '', confidence: 0 }), close: () => Promise.resolve() };
  const summary = z.object({ data: z.object({ drafts: z.object({ pending: z.number(), approved: z.number() }) }).catchall(z.number()) });
  const page = z.object({ data: z.object({ items: z.array(z.looseObject({ id: z.string(), status: z.string() })) }) });

  it('counts jobs per status and lists decided jobs by when they were decided', async () => {
    const job = (role: string) => `We are hiring a ${role}, 2 years experience. Apply: https://acme.example/jobs/${role.replace(/\s/g, '-')}`;
    await ingest.ingest([textPost(GROUP, job('Backend Developer'), { id: 'A' }), textPost(GROUP, job('Data Analyst'), { id: 'B' }), textPost(GROUP, job('Product Designer'), { id: 'C' })], 'live');
    await runPipeline(fakeOcr);
    const jobs = await db.prisma.jobPost.findMany({ include: { message: true } });
    const idOf = (wa: string) => jobs.find((entry) => entry.message?.waMessageId === wa)?.id ?? '';
    await request(app).patch(`/api/jobs/${idOf('A')}`).set(AUTH).send({ status: 'skipped' });
    await request(app).patch(`/api/jobs/${idOf('B')}`).set(AUTH).send({ status: 'applied' });

    const counts = summary.parse((await request(app).get('/api/jobs/summary').set(AUTH)).body).data;
    const decided = page.parse((await request(app).get('/api/jobs?sort=decided').set(AUTH)).body).data.items;

    expect(counts).toEqual({ new: 1, shortlisted: 0, skipped: 1, applied: 1, duplicate: 0, contacted: 0, replied: 0, drafts: { pending: 0, approved: 0 } });
    expect(decided.map((entry) => entry.id)).toEqual([idOf('B'), idOf('A')]);
  });
});
