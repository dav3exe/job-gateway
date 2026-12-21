import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { OggOpusDecoder } from 'ogg-opus-decoder';
import type { Logger } from 'pino';
import { safeReason } from '../lib/errors.js';
import { opusSeconds } from '../lib/ogg-opus.js';
import type { PrismaClient } from '../lib/prisma.js';

/** What a voice note became: its English text, or the other language it was spoken in (not transcribed). */
export type VoiceNoteResult = { text: string } | { language: string };

export interface Transcriber {
  transcribe(filePath: string): Promise<VoiceNoteResult>;
  close(): Promise<void>;
}

export const SPEECH_RATE = 16_000;

/** Voice notes longer than this are not transcribed. */
export const MAX_VOICE_NOTE_SECONDS = 10 * 60;

/** Mono 48 kHz (Opus) to 16 kHz (the speech models): average each group of samples, a simple low-pass. */
export function resampleTo16k(samples: Float32Array, fromRate: number): Float32Array {
  const ratio = fromRate / SPEECH_RATE;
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

const PIECE_SECONDS = 30;
const SEARCH_SECONDS = 5;
const WINDOW_SECONDS = 0.1;

/**
 * Splits audio into pieces of at most 30 s, the length Parakeet handles well (a 3 minute note in one piece took
 * 3.7 GB of memory; in 30 s pieces 1.5 GB). Each cut is made at the quietest 100 ms in the last 5 s before the
 * limit, so a cut rarely falls inside a word.
 */
export function splitForSpeech(samples: Float32Array, rate = SPEECH_RATE): Float32Array[] {
  const max = PIECE_SECONDS * rate;
  const window = Math.max(1, Math.round(WINDOW_SECONDS * rate));
  const pieces: Float32Array[] = [];
  let start = 0;
  while (samples.length - start > max) {
    const searchFrom = start + max - SEARCH_SECONDS * rate;
    let cut = start + max;
    let quietest = Number.POSITIVE_INFINITY;
    for (let at = searchFrom; at + window <= start + max; at += window) {
      let energy = 0;
      for (let i = at; i < at + window; i += 1) energy += (samples[i] ?? 0) ** 2;
      if (energy < quietest) {
        quietest = energy;
        cut = at + Math.floor(window / 2);
      }
    }
    pieces.push(samples.subarray(start, cut));
    start = cut;
  }
  if (samples.length > start) pieces.push(samples.subarray(start));
  return pieces;
}

/** The speech models behind the transcriber: English speech to text, and which language audio is in. */
export interface SpeechEngine {
  /** English text for at most 30 s of 16 kHz mono audio. */
  recognize(samples: Float32Array): Promise<string>;
  /** A 2-letter language code for the audio (only its first 30 s are used). */
  language(samples: Float32Array): string;
}

export interface DecodedAudio {
  channelData: Float32Array[];
  sampleRate: number;
}

async function decodeOggOpus(bytes: Uint8Array): Promise<DecodedAudio> {
  const decoder = new OggOpusDecoder();
  await decoder.ready;
  try {
    return await decoder.decodeFile(bytes);
  } finally {
    decoder.free();
  }
}

/**
 * Local speech to text with Parakeet (English). Voice notes arrive as Ogg/Opus files (other formats are rejected)
 * and get a language check first: a note in another language is not transcribed, and its language is returned
 * instead. A note over MAX_VOICE_NOTE_SECONDS is refused before it is decoded. If the check itself fails the note is transcribed anyway. Dictation arrives already decoded and skips
 * the check (the owner speaks English into the dashboard). The engine is loaded on first use, and one clip runs
 * at a time, so a dictation and a voice note never load the models twice or compete for them.
 */
export function createSpeechTranscriber(
  loadEngine: () => Promise<SpeechEngine>,
  logger: Logger,
  decode: (bytes: Uint8Array) => Promise<DecodedAudio> = decodeOggOpus,
): Transcriber & SpeechToText {
  let engine: Promise<SpeechEngine> | undefined;
  let queue: Promise<unknown> = Promise.resolve();

  const enqueue = <T>(work: (speech: SpeechEngine) => Promise<T>): Promise<T> => {
    const next = queue.then(async () => {
      engine ??= loadEngine();
      try {
        return await work(await engine);
      } catch (error) {
        // A model that failed to load is tried again on the next clip.
        if (await engine.then(() => false, () => true)) engine = undefined;
        throw error;
      }
    });
    // A failed clip must not block the ones after it.
    queue = next.catch(() => undefined);
    return next;
  };

  const recognizeAll = async (speech: SpeechEngine, samples: Float32Array): Promise<string> => {
    const parts: string[] = [];
    for (const piece of splitForSpeech(samples)) parts.push((await speech.recognize(piece)).trim());
    return parts.filter((part) => part.length > 0).join(' ');
  };

  const languageOf = (speech: SpeechEngine, samples: Float32Array): string | null => {
    try {
      return speech.language(samples.subarray(0, PIECE_SECONDS * SPEECH_RATE));
    } catch (error) {
      logger.warn({ reason: safeReason(error) }, 'Language check failed; transcribing the voice note anyway');
      return null;
    }
  };

  return {
    async transcribe(filePath) {
      const bytes = new Uint8Array(await readFile(filePath));
      if (opusSeconds(bytes) > MAX_VOICE_NOTE_SECONDS) {
        throw new Error(`The voice note is longer than ${String(MAX_VOICE_NOTE_SECONDS / 60)} minutes, so it was not transcribed.`);
      }
      const decoded = await decode(bytes);
      const samples = resampleTo16k(toMono(decoded.channelData), decoded.sampleRate);
      return enqueue(async (speech) => {
        const language = languageOf(speech, samples);
        if (language !== null && language !== 'en') return { language };
        return { text: await recognizeAll(speech, samples) };
      });
    },
    transcribePcm: (samples) => enqueue((speech) => recognizeAll(speech, samples)),
    async close() {
      engine = undefined;
      await queue;
    },
  };
}

/** Transcribes downloaded voice notes, one at a time. */
export class TranscriptionService {
  private stopping = false;
  private current: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly prisma: PrismaClient,
    private readonly transcriber: Transcriber,
    private readonly mediaDir: string,
    private readonly logger: Logger,
  ) {}

  /** Starts no more voice notes, and waits for the one being transcribed. */
  async stop(): Promise<void> {
    this.stopping = true;
    await this.current.catch(() => undefined);
  }

  /** done: transcribed; otherLanguage: not transcribed because it is not in English; failed: could not be read. */
  processPending(limit = 3): Promise<{ done: number; otherLanguage: number; failed: number }> {
    const run = this.transcribePending(limit);
    this.current = run;
    return run;
  }

  private async transcribePending(limit: number): Promise<{ done: number; otherLanguage: number; failed: number }> {
    const rows = await this.prisma.message.findMany({
      where: { transcriptStatus: 'pending', mediaPath: { not: null }, chat: { monitored: true } },
      orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
      take: limit,
      select: { id: true, mediaPath: true },
    });
    let done = 0;
    let otherLanguage = 0;
    let failed = 0;
    for (const row of rows) {
      if (this.stopping) break;
      if (!row.mediaPath) continue;
      // Failed until it succeeds: if the gateway stops part way through, this note is not tried again on every start.
      await this.prisma.message.update({ where: { id: row.id }, data: { transcriptStatus: 'failed' } });
      try {
        const result = await this.transcriber.transcribe(join(this.mediaDir, row.mediaPath));
        if ('language' in result) {
          await this.prisma.message.update({
            where: { id: row.id },
            data: { transcriptStatus: 'other_language', transcriptLanguage: result.language, transcript: null },
          });
          otherLanguage += 1;
          continue;
        }
        await this.prisma.message.update({
          where: { id: row.id },
          // The new text means job detection and the embedding must look at this message again.
          data: { transcriptStatus: 'done', transcript: result.text.length > 0 ? result.text : null, transcriptLanguage: null, processingStatus: 'none', embeddedAt: null },
        });
        done += 1;
      } catch (error) {
        failed += 1;
        this.logger.warn({ messageId: row.id, reason: safeReason(error) }, 'Transcription failed');
      }
    }
    return { done, otherLanguage, failed };
  }
}
