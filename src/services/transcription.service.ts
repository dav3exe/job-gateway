import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';
import { OggOpusDecoder } from 'ogg-opus-decoder';
import type { Logger } from 'pino';
import { safeReason } from '../lib/errors.js';
import { MODEL_DTYPE, MODELS } from '../lib/models.js';
import type { PrismaClient } from '../lib/prisma.js';

export interface Transcriber {
  transcribe(filePath: string): Promise<string>;
  close(): Promise<void>;
}

const WHISPER_RATE = 16_000;

/** Mono 48 kHz (Opus) to 16 kHz (Whisper): average each group of samples, a simple low-pass. */
export function resampleTo16k(samples: Float32Array, fromRate: number): Float32Array {
  const ratio = fromRate / WHISPER_RATE;
  const length = Math.floor(samples.length / ratio);
  const out = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    const start = Math.floor(i * ratio);
    const end = Math.min(samples.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j += 1) sum += samples[j] ?? 0;
    out[i] = end > start ? sum / (end - start) : 0;
  }
  return out;
}

/** Averages channels to mono. */
export function toMono(channels: Float32Array[]): Float32Array {
  const [first] = channels;
  if (!first) return new Float32Array(0);
  if (channels.length === 1) return first;
  const mono = new Float32Array(first.length);
  for (const channel of channels) for (let i = 0; i < mono.length; i += 1) mono[i] = (mono[i] ?? 0) + (channel[i] ?? 0) / channels.length;
  return mono;
}

function textOfPart(part: unknown): string {
  return typeof part === 'object' && part !== null && 'text' in part && typeof part.text === 'string' ? part.text : '';
}

/** Speech to text for audio that is already decoded: 16 kHz mono samples (dictation from the dashboard). */
export interface SpeechToText {
  transcribePcm(samples: Float32Array): Promise<string>;
}

/** 16-bit little-endian PCM to floats in -1..1. An odd byte count is not 16-bit audio. */
export function pcm16ToFloat32(bytes: Uint8Array): Float32Array {
  if (bytes.length % 2 !== 0) throw new RangeError('16-bit audio needs an even number of bytes.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Float32Array(bytes.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = view.getInt16(i * 2, true) / 32_768;
  return out;
}

/**
 * Local Whisper tiny.en. Voice notes arrive as Ogg/Opus files (other formats are rejected);
 * dictation arrives already decoded. One model is shared, and runs one clip at a time, so a
 * dictation and a voice note never load it twice or compete for it.
 */
export function createWhisperTranscriber(): Transcriber & SpeechToText {
  let asr: Promise<AutomaticSpeechRecognitionPipeline> | undefined;
  let queue: Promise<unknown> = Promise.resolve();

  const run = (audio: Float32Array): Promise<string> => {
    const next = queue.then(async () => {
      asr ??= pipeline('automatic-speech-recognition', MODELS.transcription, { dtype: MODEL_DTYPE });
      // Clips over 30 s are transcribed in overlapping 30 s chunks.
      const result: unknown = await (await asr)(audio, { chunk_length_s: 30, stride_length_s: 5 });
      const parts: unknown[] = Array.isArray(result) ? result : [result];
      return parts.map(textOfPart).join(' ').trim();
    });
    // A failed clip must not block the ones after it.
    queue = next.catch(() => undefined);
    return next;
  };

  return {
    async transcribe(filePath) {
      const decoder = new OggOpusDecoder();
      await decoder.ready;
      try {
        const decoded = await decoder.decodeFile(new Uint8Array(await readFile(filePath)));
        return await run(resampleTo16k(toMono(decoded.channelData), decoded.sampleRate));
      } finally {
        decoder.free();
      }
    },
    transcribePcm: run,
    async close() {
      if (asr) await (await asr).dispose();
      asr = undefined;
    },
  };
}

/** Transcribes downloaded voice notes, one at a time. */
export class TranscriptionService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly transcriber: Transcriber,
    private readonly mediaDir: string,
    private readonly logger: Logger,
  ) {}

  async processPending(limit = 3): Promise<{ done: number; failed: number }> {
    const rows = await this.prisma.message.findMany({
      where: { transcriptStatus: 'pending', mediaPath: { not: null }, chat: { monitored: true } },
      orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
      take: limit,
      select: { id: true, mediaPath: true },
    });
    let done = 0;
    let failed = 0;
    for (const row of rows) {
      if (!row.mediaPath) continue;
      try {
        const text = await this.transcriber.transcribe(join(this.mediaDir, row.mediaPath));
        await this.prisma.message.update({
          where: { id: row.id },
          // The new text means job detection and the embedding must look at this message again.
          data: { transcriptStatus: 'done', transcript: text.length > 0 ? text : null, processingStatus: 'none', embeddedAt: null },
        });
        done += 1;
      } catch (error) {
        failed += 1;
        await this.prisma.message.update({ where: { id: row.id }, data: { transcriptStatus: 'failed' } });
        this.logger.warn({ messageId: row.id, reason: safeReason(error) }, 'Transcription failed');
      }
    }
    return { done, failed };
  }
}
