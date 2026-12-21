import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { createJobBodySchema } from '../../src/schemas/api.schema.js';
import { JobQueryService } from '../../src/services/job-query.service.js';
import { GatewayEvents } from '../../src/lib/events.js';
import { sealMediaRef } from '../../src/lib/media-ref.js';
import { configureModels, isModelDownloaded, isSemanticSearchSupported, MODELS } from '../../src/lib/models.js';
import { createMiniLmEmbedder, EmbeddingService, type Embedder } from '../../src/services/embedding.service.js';
import { IngestService } from '../../src/services/ingest.service.js';
import { JobService } from '../../src/services/job.service.js';
import { TranscriptionService, type Transcriber } from '../../src/services/transcription.service.js';
import { normalizeMessage } from '../../src/whatsapp/normalize.js';
import { silentLogger, syntheticMessage } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const GROUP = '934ac5b5@g.us';
const SELF = '51779746@lid';
const API_KEY = 'test-key-0123456789-0123456789-0123456789';
const AUTH = { Authorization: `Bearer ${API_KEY}` };
const key = randomBytes(32);
const root = process.cwd();
const embeddingsModelHere = isSemanticSearchSupported() && isModelDownloaded(root, MODELS.embeddings);

let db: TestDb;
let ingest: IngestService;
let mediaDir: string;

function post(remoteJid: string, id: string, text: string) {
  const result = normalizeMessage(
    syntheticMessage({ remoteJid, id, participant: remoteJid === GROUP ? 'd71bc964@lid' : undefined, message: { conversation: text } }),
  );
  if (!result.ok) throw new Error(result.reason);
  return result.event;
}

beforeEach(async () => {
  db = createTestDb();
  mediaDir = mkdtempSync(join(tmpdir(), 'wag-audio-'));
  ingest = new IngestService(db.prisma, { targetGroupName: 'reerac', selfMarker: 'x' }, silentLogger, {
    sealMediaRef: (ref) => sealMediaRef(ref, key),
    downloadKinds: new Set(['image', 'document', 'audio']),
  });
  await ingest.upsertChats([
    { jid: GROUP, type: 'group', name: 'Reerac Group 5' },
    { jid: '999@g.us', type: 'group', name: 'Family' },
  ]);
  await ingest.seedSelf([SELF]);
});

afterEach(async () => {
  await db.cleanup();
  rmSync(mediaDir, { recursive: true, force: true });
});

describe('voice note transcription', () => {
  /** Stand-in for Parakeet: no voice recording can be committed, the live run covers the real model. */
  const fakeSpeech: Transcriber = {
    transcribe: () => Promise.resolve({ text: 'Forwarded from a friend: we are hiring a backend developer, send your CV to hr@acme.example' }),
    close: () => Promise.resolve(),
  };

  async function storeDownloadedVoiceNote(id: string, forwarded: boolean) {
    const result = normalizeMessage(
      syntheticMessage({
        remoteJid: SELF,
        id,
        message: {
          audioMessage: {
            mimetype: 'audio/ogg; codecs=opus',
            mediaKey: new Uint8Array(32),
            directPath: '/a',
            ...(forwarded ? { contextInfo: { isForwarded: true } } : {}),
          },
        },
      }),
    );
    if (!result.ok) throw new Error(result.reason);
    await ingest.ingest([result.event], 'live');
    const row = await db.prisma.message.findFirstOrThrow({ where: { waMessageId: id } });
    writeFileSync(join(mediaDir, `${row.id}.ogg`), 'fake');
    return db.prisma.message.update({
      where: { id: row.id },
      data: { mediaStatus: 'downloaded', mediaPath: `${row.id}.ogg`, transcriptStatus: 'pending' },
    });
  }

  it('queues voice notes for download when transcription is on', async () => {
    const result = normalizeMessage(
      syntheticMessage({ remoteJid: SELF, id: 'VN0', message: { audioMessage: { mimetype: 'audio/ogg', mediaKey: new Uint8Array(32), directPath: '/a' } } }),
    );
    if (!result.ok) throw new Error(result.reason);

    await ingest.ingest([result.event], 'live');

    expect((await db.prisma.message.findFirstOrThrow({ where: { waMessageId: 'VN0' } })).mediaStatus).toBe('pending');
  });

  it('stores the transcript, then a forwarded voice note about a job becomes a job', async () => {
    await storeDownloadedVoiceNote('VN1', true);
    const jobs = new JobService(db.prisma, silentLogger);

    const beforeTranscript = await jobs.detectNew();
    const transcribed = await new TranscriptionService(db.prisma, fakeSpeech, mediaDir, silentLogger).processPending();
    const afterTranscript = await jobs.detectNew();

    expect(beforeTranscript).toEqual({ created: 0, duplicates: 0, notJobs: 0 });
    expect(transcribed).toEqual({ done: 1, otherLanguage: 0, failed: 0 });
    expect(afterTranscript.created).toBe(1);
    const row = await db.prisma.message.findFirstOrThrow({ where: { waMessageId: 'VN1' } });
    expect(row.transcript).toContain('backend developer');
    expect(row.embeddedAt).toBeNull();
  });

  it('marks a voice note failed when it cannot be decoded, without stopping the rest', async () => {
    await storeDownloadedVoiceNote('VN2', false);
    const broken: Transcriber = { transcribe: () => Promise.reject(new Error('not Ogg/Opus')), close: () => Promise.resolve() };

    const result = await new TranscriptionService(db.prisma, broken, mediaDir, silentLogger).processPending();

    expect(result).toEqual({ done: 0, otherLanguage: 0, failed: 1 });
    expect((await db.prisma.message.findFirstOrThrow({ where: { waMessageId: 'VN2' } })).transcriptStatus).toBe('failed');
  });

  it('takes a voice note off the queue before transcribing it, so an interrupted one is not tried again', async () => {
    const note = await storeDownloadedVoiceNote('VN4', false);
    let during: string | undefined;
    const watching: Transcriber = {
      transcribe: async () => {
        during = (await db.prisma.message.findUniqueOrThrow({ where: { id: note.id } })).transcriptStatus;
        return { text: 'hello' };
      },
      close: () => Promise.resolve(),
    };

    await new TranscriptionService(db.prisma, watching, mediaDir, silentLogger).processPending();

    expect(during).toBe('failed');
    expect((await db.prisma.message.findUniqueOrThrow({ where: { id: note.id } })).transcriptStatus).toBe('done');
  });

  it('finishes the voice note it is on when stopped, and leaves the others waiting', async () => {
    await storeDownloadedVoiceNote('VN5', false);
    await storeDownloadedVoiceNote('VN6', false);
    let stopped: Promise<void> | undefined;
    const service: TranscriptionService = new TranscriptionService(
      db.prisma,
      {
        transcribe: () => {
          stopped = service.stop();
          return Promise.resolve({ text: 'hello' });
        },
        close: () => Promise.resolve(),
      },
      mediaDir,
      silentLogger,
    );

    await service.processPending();
    await stopped;

    const rows = await db.prisma.message.findMany({ where: { waMessageId: { in: ['VN5', 'VN6'] } } });
    expect(rows.map((row) => row.transcriptStatus).sort()).toEqual(['done', 'pending']);
  });

  it('does not transcribe a voice note in another language, and records the language', async () => {
    await storeDownloadedVoiceNote('VN3', true);
    const french: Transcriber = { transcribe: () => Promise.resolve({ language: 'fr' }), close: () => Promise.resolve() };
    const jobs = new JobService(db.prisma, silentLogger);

    const result = await new TranscriptionService(db.prisma, french, mediaDir, silentLogger).processPending();
    const detected = await jobs.detectNew();

    expect(result).toEqual({ done: 0, otherLanguage: 1, failed: 0 });
    const row = await db.prisma.message.findFirstOrThrow({ where: { waMessageId: 'VN3' } });
    expect(row.transcriptStatus).toBe('other_language');
    expect(row.transcriptLanguage).toBe('fr');
    expect(row.transcript).toBeNull();
    // No longer pending, so the rest of the pipeline moves past it instead of waiting.
    expect(detected.created).toBe(0);
  });
});

describe.skipIf(!embeddingsModelHere)('meaning-based search with the real MiniLM model', () => {
  let embedder: Embedder;
  let app: Express;
  let service: EmbeddingService;

  beforeAll(() => {
    configureModels(root, false);
    embedder = createMiniLmEmbedder();
  });

  afterAll(async () => {
    await embedder.close();
  });

  beforeEach(async () => {
    // "Family" was monitored for a while, then switched off: its stored messages remain until purged.
    await db.prisma.chat.update({ where: { jid: '999@g.us' }, data: { monitored: true } });
    await ingest.ingest(
      [
        post(GROUP, 'BACKEND', 'Hiring: Node.js backend engineer, fully remote, 3 years building REST APIs with PostgreSQL'),
        post(GROUP, 'CHEF', 'Restaurant in Ikeja needs an experienced chef for continental dishes, resume immediately'),
        post(GROUP, 'FOOTBALL', 'Who watched the match last night? What a goal in the second half'),
        post(SELF, 'NOTE', 'Note to self: I only want remote software jobs, minimum salary 400k a month'),
        post('999@g.us', 'FAMILY', 'Remote backend developer job at my office, send me your CV'),
      ],
      'live',
    );
    service = new EmbeddingService(db.prisma, embedder, silentLogger);
    await service.processPending();
    await db.prisma.chat.update({ where: { jid: '999@g.us' }, data: { monitored: false } });
    expect(await db.prisma.message.count({ where: { waMessageId: 'FAMILY', embedding: { not: null } } })).toBe(1);
    app = createApp({
      prisma: db.prisma,
      whatsapp: { status: () => 'open', logout: () => Promise.resolve() },
      apiKey: API_KEY,
      logger: silentLogger,
      mediaDir,
      events: new GatewayEvents(),
      search: service,
    });
  });

  it('indexes website jobs and finds them with messages, keeping or leaving them out by source', async () => {
    await new JobQueryService(db.prisma).create(
      createJobBodySchema.parse({
        url: 'https://jobs.example/golang-backend',
        title: 'Golang backend engineer',
        description: 'Golang backend engineer, remote. Build REST APIs and microservices with PostgreSQL.',
      }),
      'agent',
    );
    await service.processPending();
    const kinds = async (query: string) => {
      const res = await request(app).get(`/api/search?q=remote%20backend%20engineer${query}`).set(AUTH);
      expect(res.status).toBe(200);
      return z
        .object({ data: z.object({ items: z.array(z.object({ score: z.number(), message: z.unknown().optional(), job: z.unknown().optional() })) }) })
        .parse(res.body)
        .data.items.map((item) => (item.job ? 'job' : 'message'));
    };

    expect((await kinds('')).slice(0, 2)).toContain('job');
    expect(await kinds('&platform=web')).toEqual(['job']);
    expect(await kinds('&platform=email')).toEqual([]);
    expect(await kinds('&platform=whatsapp')).not.toContain('job');
  }, 30_000);

  it('finds a lead picked out of a digest under its chat\'s app, not under websites', async () => {
    const digest = await db.prisma.message.findFirstOrThrow({ where: { waMessageId: 'BACKEND' } });
    await new JobQueryService(db.prisma).create(
      createJobBodySchema.parse({
        url: 'https://lead.example/',
        fromMessageId: digest.id,
        title: 'Lead Labs',
        description: 'Lead Labs, a new remote startup hiring a backend engineer for REST APIs with PostgreSQL.',
        kind: 'opportunity',
      }),
      'agent',
    );
    await service.processPending();
    const jobsFound = async (query: string) => {
      const res = await request(app).get(`/api/search?q=remote%20backend%20engineer${query}`).set(AUTH);
      expect(res.status).toBe(200);
      return z.object({ data: z.object({ items: z.array(z.object({ job: z.unknown().optional() })) }) }).parse(res.body).data.items.filter((item) => item.job).length;
    };

    expect(await jobsFound('&platform=whatsapp')).toBe(1);
    expect(await jobsFound('&platform=web')).toBe(0);
  }, 30_000);

  const hits = z.object({
    data: z.object({ items: z.array(z.object({ score: z.number(), message: z.looseObject({ waMessageId: z.string() }) })) }),
  });

  it('ranks the backend job first among group posts for a query worded differently from the post', async () => {
    const res = await request(app).get('/api/search?q=remote%20software%20developer%20position&role=job_source').set(AUTH);

    expect(res.status).toBe(200);
    const ids = hits.parse(res.body).data.items.map((item) => item.message.waMessageId);
    expect(ids).toEqual(['BACKEND', 'CHEF', 'FOOTBALL']);
  }, 30_000);

  it('finds close matches across sources, and never in unmonitored chats', async () => {
    const res = await request(app).get('/api/search?q=remote%20software%20developer%20position').set(AUTH);

    const ids = hits.parse(res.body).data.items.map((item) => item.message.waMessageId);
    // My own note ("only remote software jobs") is genuinely close to this query, so it ranks with the job.
    expect(ids.slice(0, 2).sort()).toEqual(['BACKEND', 'NOTE']);
    expect(ids).not.toContain('FAMILY');
  }, 30_000);

  it('filters by source', async () => {
    const res = await request(app).get('/api/search?q=what%20salary%20do%20I%20want&role=self').set(AUTH);

    expect(hits.parse(res.body).data.items.map((item) => item.message.waMessageId)).toEqual(['NOTE']);
  }, 30_000);
});

describe('search without the model', () => {
  // A computer that cannot run it answers 501 instead: the next test.
  it.skipIf(!isSemanticSearchSupported())('answers 503 FEATURE_UNAVAILABLE instead of failing', async () => {
    const app = createApp({
      prisma: db.prisma,
      whatsapp: { status: () => 'open', logout: () => Promise.resolve() },
      apiKey: API_KEY,
      logger: silentLogger,
      mediaDir,
      events: new GatewayEvents(),
    });

    const res = await request(app).get('/api/search?q=backend').set(AUTH);

    expect(res.status).toBe(503);
    expect(z.object({ code: z.string() }).parse(res.body).code).toBe('FEATURE_UNAVAILABLE');
  });

  it('answers 501 FEATURE_UNSUPPORTED on a computer that cannot run it (an Intel Mac)', async () => {
    const platform = Object.getOwnPropertyDescriptor(process, 'platform');
    const arch = Object.getOwnPropertyDescriptor(process, 'arch');
    Object.defineProperty(process, 'platform', { value: 'darwin' });
    Object.defineProperty(process, 'arch', { value: 'x64' });
    try {
      const app = createApp({
        prisma: db.prisma,
        whatsapp: { status: () => 'open', logout: () => Promise.resolve() },
        apiKey: API_KEY,
        logger: silentLogger,
        mediaDir,
        events: new GatewayEvents(),
      });

      const res = await request(app).get('/api/search?q=backend').set(AUTH);

      expect(res.status).toBe(501);
      expect(z.object({ code: z.string() }).parse(res.body).code).toBe('FEATURE_UNSUPPORTED');
    } finally {
      if (platform) Object.defineProperty(process, 'platform', platform);
      if (arch) Object.defineProperty(process, 'arch', arch);
    }
  });
});
