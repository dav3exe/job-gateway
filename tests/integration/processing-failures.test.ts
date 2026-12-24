import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { REPOST_WINDOW_DAYS } from '../../src/lib/job-text.js';
import { EmbeddingService, type Embedder } from '../../src/services/embedding.service.js';
import { IngestService } from '../../src/services/ingest.service.js';
import { findOriginalJob, JobService } from '../../src/services/job.service.js';
import { MediaService } from '../../src/services/media.service.js';
import { ProcessingService } from '../../src/services/processing.service.js';
import { normalizeMessage } from '../../src/whatsapp/normalize.js';
import { silentLogger, syntheticMessage } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const GROUP = '934ac5b5@g.us';
const JOB_TEXT = 'Hiring: Node.js backend engineer, fully remote, 3 years building REST APIs with PostgreSQL';

let db: TestDb;
let ingest: IngestService;

function post(id: string, text: string) {
  const result = normalizeMessage(syntheticMessage({ remoteJid: GROUP, id, participant: 'd71bc964@lid', message: { conversation: text } }));
  if (!result.ok) throw new Error(result.reason);
  return result.event;
}

/** An embedder that fails any batch holding one of the given words, the way a model breaks on one bad input. */
function embedderFailingOn(...words: string[]): Embedder {
  return {
    embed: (texts) =>
      texts.some((text) => words.some((word) => text.includes(word)))
        ? Promise.reject(new Error('Embedding failed'))
        : Promise.resolve(texts.map(() => new Float32Array([1, 0]))),
    close: () => Promise.resolve(),
  };
}

/** A model that cannot run at all (for example, it failed to load). */
const brokenModel: Embedder = { embed: () => Promise.reject(new Error('Embedding failed')), close: () => Promise.resolve() };

beforeEach(async () => {
  db = createTestDb();
  ingest = new IngestService(db.prisma, { targetGroupName: 'reerac', selfMarker: 'x' }, silentLogger);
  await ingest.upsertChats([{ jid: GROUP, type: 'group', name: 'Reerac Group 5' }]);
});

afterEach(async () => {
  await db.cleanup();
});

describe('a failing processing step', () => {
  it('still lets new chat jobs be detected, and leaves the messages waiting to be embedded', async () => {
    await ingest.ingest([post('JOB', JOB_TEXT)], 'live');
    const media = new MediaService(
      db.prisma,
      { downloadMedia: () => Promise.reject(new Error('No media expected')) },
      { encryptionKey: randomBytes(32), mediaDir: join(tmpdir(), 'wag-unused-media'), maxBytes: 1_048_576 },
      silentLogger,
    );
    const processing = new ProcessingService(
      {
        media,
        embeddings: new EmbeddingService(db.prisma, brokenModel, silentLogger),
        jobs: new JobService(db.prisma, silentLogger),
      },
      silentLogger,
    );

    await processing.runOnce();

    const message = await db.prisma.message.findFirstOrThrow({ where: { text: JOB_TEXT }, include: { job: true } });
    expect(message.job?.status).toBe('new');
    expect(message.embeddedAt).toBeNull();
  });
});

describe('embedding a batch with one text the model cannot embed', () => {
  it('saves the others with a vector and the bad one without, so the batch is not retried forever', async () => {
    await ingest.ingest([post('GOOD', 'A long enough message about a remote role'), post('BAD', 'A long enough message that is BROKEN')], 'live');
    const embeddings = new EmbeddingService(db.prisma, embedderFailingOn('BROKEN'), silentLogger);

    expect(await embeddings.processPending()).toEqual({ embedded: 2 });

    const good = await db.prisma.message.findFirstOrThrow({ where: { text: { contains: 'remote role' } } });
    const bad = await db.prisma.message.findFirstOrThrow({ where: { text: { contains: 'BROKEN' } } });
    expect(good.embeddedAt).not.toBeNull();
    expect(good.embedding).not.toBeNull();
    expect(bad.embeddedAt).not.toBeNull();
    expect(bad.embedding).toBeNull();
  });

  it('keeps every row waiting when no text can be embedded (the model itself is down)', async () => {
    await ingest.ingest([post('ONE', 'A long enough message about a remote role'), post('TWO', 'Another long enough message about a role')], 'live');
    const embeddings = new EmbeddingService(db.prisma, brokenModel, silentLogger);

    await expect(embeddings.processPending()).rejects.toThrow('Embedding failed');

    expect(await db.prisma.message.count({ where: { embeddedAt: null } })).toBe(2);
  });
});

describe('findOriginalJob', () => {
  it('finds a repost of a recent job when more than 1000 older jobs are in the repost window', async () => {
    const older = new Date(Date.now() - (REPOST_WINDOW_DAYS - 5) * 86_400_000);
    await db.prisma.jobPost.createMany({
      data: Array.from({ length: 1001 }, (_, index) => ({
        origin: 'web',
        dedupeKey: `older-${String(index)}`,
        text: `Warehouse picker needed for night shifts in city number ${String(index)}`,
        createdAt: older,
      })),
    });
    const recent = await db.prisma.jobPost.create({
      data: { origin: 'web', dedupeKey: 'recent', text: JOB_TEXT, createdAt: new Date(Date.now() - 86_400_000) },
    });

    expect(await findOriginalJob(db.prisma, JOB_TEXT, 'repost-with-another-key')).toEqual({ id: recent.id });
  });
});
