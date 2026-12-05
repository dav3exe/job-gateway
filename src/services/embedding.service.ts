import { chatPlatformWhere, type ChatPlatform } from '../lib/platform.js';
import { pipeline, type FeatureExtractionPipeline } from '@huggingface/transformers';
import type { Logger } from 'pino';
import { MODEL_DTYPE, MODELS } from '../lib/models.js';
import type { PrismaClient } from '../lib/prisma.js';
import { combinedText } from './job.service.js';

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
      extractor ??= pipeline('feature-extraction', MODELS.embeddings, { dtype: MODEL_DTYPE });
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

export interface SearchHit {
  messageId: string;
  score: number;
}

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
    if (rows.length === 0) return { embedded: 0 };
    const texts = rows.map((row) => combinedText(row.text, row.ocrText, row.transcript).slice(0, MAX_CHARS));
    const usable = rows.flatMap((row, index) => ((texts[index] ?? '').trim().length >= MIN_CHARS ? [index] : []));
    const vectors = await this.embedder.embed(usable.map((index) => texts[index] ?? ''));
    const byIndex = new Map(usable.map((index, position) => [index, vectors[position]]));
    const now = new Date();
    for (const [index, row] of rows.entries()) {
      const vector = byIndex.get(index);
      await this.prisma.message.update({
        where: { id: row.id },
        data: { embeddedAt: now, embedding: vector ? toBytes(vector) : null },
      });
    }
    return { embedded: rows.length };
  }

  /** Messages closest in meaning to the query, best first. Only monitored chats are searched. */
  async search(query: string, options: { role?: 'job_source' | 'self'; platform?: ChatPlatform[]; limit: number }): Promise<SearchHit[]> {
    const [queryVector] = await this.embedder.embed([query.slice(0, MAX_CHARS)]);
    if (!queryVector) return [];
    const rows = await this.prisma.message.findMany({
      where: {
        embedding: { not: null },
        deletedAt: null,
        chat: { monitored: true, ...(options.role ? { role: options.role } : {}), ...chatPlatformWhere(options.platform) },
      },
      select: { id: true, embedding: true },
    });
    const hits = rows.flatMap((row) =>
      row.embedding ? [{ messageId: row.id, score: cosine(queryVector, fromBytes(row.embedding)) }] : [],
    );
    hits.sort((a, b) => b.score - a.score);
    this.logger.debug({ candidates: rows.length }, 'Semantic search');
    return hits.slice(0, options.limit);
  }
}
