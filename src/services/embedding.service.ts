import type { Prisma } from '../generated/prisma/client.js';
import { chatPlatformWhere, type ChatPlatform } from '../lib/platform.js';
import type { FeatureExtractionPipeline } from '@huggingface/transformers';
import type { Logger } from 'pino';
import { loadTransformers, MODEL_DTYPE, MODELS } from '../lib/models.js';
import type { PrismaClient } from '../lib/prisma.js';
import { combinedText } from '../lib/job-text.js';

export interface Embedder {
  /** One normalised vector per text, in order. */
  embed(texts: string[]): Promise<Float32Array[]>;
  close(): Promise<void>;
}

/** Shorter content (an emoji, "ok") carries no meaning worth searching. */
const MIN_CHARS = 12;
/** MiniLM reads at most 256 word pieces; longer posts are cut, which keeps the start (usually the role). */
const MAX_CHARS = 2_000;

export function createMiniLmEmbedder(): Embedder {
  let extractor: Promise<FeatureExtractionPipeline> | undefined;
  return {
    async embed(texts) {
      if (texts.length === 0) return [];
      // A failed load is forgotten, so the next run tries again instead of failing forever.
      extractor ??= loadTransformers()
        .then(({ pipeline }) => pipeline('feature-extraction', MODELS.embeddings, { dtype: MODEL_DTYPE }))
        .catch((error: unknown) => {
          extractor = undefined;
          throw error;
        });
      const output = await (await extractor)(texts, { pooling: 'mean', normalize: true });
      const dims = output.dims.at(-1) ?? 0;
      const data = output.data;
      if (!(data instanceof Float32Array)) throw new Error('Unexpected embedding output type.');
      return texts.map((_text, index) => data.slice(index * dims, (index + 1) * dims));
    },
    async close() {
      if (extractor) await (await extractor).dispose();
      extractor = undefined;
    },
  };
}

export function toBytes(vector: Float32Array): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(vector.byteLength);
  bytes.set(new Uint8Array(vector.buffer, vector.byteOffset, vector.byteLength));
  return bytes;
}

export function fromBytes(bytes: Uint8Array): Float32Array {
  const copy = new Uint8Array(bytes);
  return new Float32Array(copy.buffer, 0, Math.floor(copy.byteLength / 4));
}

/** Both vectors are normalised, so the dot product is the cosine similarity (-1 to 1). */
export function cosine(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) sum += (a[i] ?? 0) * (b[i] ?? 0);
  return sum;
}

/** A search result: a stored message, or a job from a website or alert email (those have no message). */
export type SearchHit = { kind: 'message'; id: string; score: number } | { kind: 'job'; id: string; score: number };

/** Sources a search can cover: the two chat apps, plus website and email jobs. */
export type SearchPlatform = ChatPlatform | 'web' | 'email';

/** Computes embeddings for stored messages and answers meaning-based searches. */
export class EmbeddingService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly embedder: Embedder,
    private readonly logger: Logger,
  ) {}

  async processPending(limit = 32): Promise<{ embedded: number }> {
    const rows = await this.prisma.message.findMany({
      where: {
        embeddedAt: null,
        deletedAt: null,
        ocrStatus: { not: 'pending' },
        transcriptStatus: { not: 'pending' },
        mediaStatus: { not: 'pending' },
        chat: { monitored: true },
      },
      take: limit,
      select: { id: true, text: true, ocrText: true, transcript: true },
    });
    // Website and email jobs are indexed even when no message is waiting.
    if (rows.length === 0) return { embedded: await this.processPendingJobs(limit) };
    const texts = rows.map((row) => combinedText(row.text, row.ocrText, row.transcript).slice(0, MAX_CHARS));
    const usable = rows.flatMap((row, index) => ((texts[index] ?? '').trim().length >= MIN_CHARS ? [index] : []));
    const vectors = await this.embedAll(usable.map((index) => texts[index] ?? ''));
    const byIndex = new Map(usable.map((index, position) => [index, vectors[position]]));
    const now = new Date();
    for (const [index, row] of rows.entries()) {
      const vector = byIndex.get(index);
      await this.prisma.message.update({
        where: { id: row.id },
        data: { embeddedAt: now, embedding: vector ? toBytes(vector) : null },
      });
    }
    return { embedded: rows.length + (await this.processPendingJobs(limit)) };
  }

  /** Website and email jobs have no message, so they carry their own vector. */
  private async processPendingJobs(limit: number): Promise<number> {
    const jobs = await this.prisma.jobPost.findMany({
      where: { messageId: null, embeddedAt: null },
      take: limit,
      select: { id: true, text: true },
    });
    if (jobs.length === 0) return 0;
    const texts = jobs.map((job) => (job.text ?? '').slice(0, MAX_CHARS));
    const usable = jobs.flatMap((_, index) => ((texts[index] ?? '').trim().length >= MIN_CHARS ? [index] : []));
    const vectors = await this.embedAll(usable.map((index) => texts[index] ?? ''));
    const byIndex = new Map(usable.map((index, position) => [index, vectors[position]]));
    const now = new Date();
    for (const [index, job] of jobs.entries()) {
      const vector = byIndex.get(index);
      await this.prisma.jobPost.update({ where: { id: job.id }, data: { embeddedAt: now, embedding: vector ? toBytes(vector) : null } });
    }
    return jobs.length;
  }

  /**
   * One vector per text, or none for a text the model cannot embed, so one bad text cannot keep its
   * whole batch waiting forever. When no text works at all, the model itself is failing: this throws
   * and the rows wait for the next run.
   */
  private async embedAll(texts: string[]): Promise<(Float32Array | undefined)[]> {
    try {
      return await this.embedder.embed(texts);
    } catch (error) {
      const vectors: (Float32Array | undefined)[] = [];
      for (const text of texts) vectors.push(await this.embedder.embed([text]).then(([vector]) => vector, () => undefined));
      if (vectors.every((vector) => vector === undefined)) throw error;
      this.logger.warn({ err: error, skipped: vectors.filter((vector) => vector === undefined).length }, 'Some texts could not be embedded; saved without a vector');
      return vectors;
    }
  }

  /**
   * Messages and website or email jobs closest in meaning to the query, best first, ranked together.
   * Only monitored chats are searched. `platform` limits which sources are searched (none = all);
   * `role: "self"` (your own notes) has no website or email jobs.
   */
  async search(query: string, options: { role?: 'job_source' | 'self'; platform?: SearchPlatform[]; limit: number }): Promise<SearchHit[]> {
    const [queryVector] = await this.embedder.embed([query.slice(0, MAX_CHARS)]);
    if (!queryVector) return [];
    const wanted = options.platform && options.platform.length > 0 ? options.platform : undefined;
    const chatApps = wanted?.filter((platform): platform is ChatPlatform => platform === 'whatsapp' || platform === 'telegram');
    const jobKinds = (wanted ?? ['web', 'email']).filter((platform) => platform === 'web' || platform === 'email');

    const messageRows =
      wanted && chatApps?.length === 0
        ? []
        : await this.prisma.message.findMany({
            where: {
              embedding: { not: null },
              deletedAt: null,
              chat: { monitored: true, ...(options.role ? { role: options.role } : {}), ...chatPlatformWhere(chatApps) },
            },
            select: { id: true, embedding: true },
          });
    // Jobs without a message: website and alert-email jobs, and leads picked out of a digest, which
    // belong to the digest's chat (its app and role), the same split as the jobs list uses.
    const jobScopes: Prisma.JobPostWhereInput[] = [];
    if (options.role !== 'self' && jobKinds.length > 0) {
      jobScopes.push({
        originMessageId: null,
        // Alert-email jobs are created by the gateway itself; website jobs by an agent or the owner.
        ...(jobKinds.length === 1 ? (jobKinds[0] === 'email' ? { createdBy: 'gateway' } : { NOT: { createdBy: 'gateway' } }) : {}),
      });
    }
    if (!(wanted && chatApps?.length === 0)) {
      jobScopes.push({ originMessage: { chat: { monitored: true, ...(options.role ? { role: options.role } : {}), ...chatPlatformWhere(chatApps) } } });
    }
    const jobRows =
      jobScopes.length === 0
        ? []
        : await this.prisma.jobPost.findMany({
            where: { messageId: null, embedding: { not: null }, OR: jobScopes },
            select: { id: true, embedding: true },
          });

    const hits: SearchHit[] = [
      ...messageRows.flatMap((row) => (row.embedding ? [{ kind: 'message' as const, id: row.id, score: cosine(queryVector, fromBytes(row.embedding)) }] : [])),
      ...jobRows.flatMap((row) => (row.embedding ? [{ kind: 'job' as const, id: row.id, score: cosine(queryVector, fromBytes(row.embedding)) }] : [])),
    ];
    hits.sort((a, b) => b.score - a.score);
    this.logger.debug({ messages: messageRows.length, jobs: jobRows.length }, 'Semantic search');
    return hits.slice(0, options.limit);
  }
}
