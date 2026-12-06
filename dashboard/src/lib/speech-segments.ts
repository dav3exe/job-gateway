/**
 * Splits live microphone audio into short pieces at natural pauses, so each piece can be turned into
 * text while you keep talking. Plain arithmetic on samples: no audio leaves this computer from here.
 */

const FRAME_MS = 30;
/** A pause this long ends a piece. */
const PAUSE_MS = 700;
/** A piece never runs longer than this, even without a pause. */
const MAX_PIECE_MS = 20_000;
/** Kept from just before speech starts, so the first syllable is not clipped. */
const PREROLL_MS = 300;
/** Less speech than this is a cough or a click, not words. */
const MIN_SPEECH_MS = 300;
/** Below this loudness it is never speech, however quiet the room. */
const MIN_SPEECH_LEVEL = 0.012;

const WHISPER_RATE = 16_000;

/** Any rate to 16 kHz: average each group of samples (a simple low-pass), as the gateway does for voice notes. */
export function resampleTo16k(samples: Float32Array, fromRate: number): Float32Array {
  if (fromRate === WHISPER_RATE) return samples;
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

/** Floats in -1..1 to 16-bit PCM, the format the gateway's dictation endpoint takes. */
export function toPcm16(samples: Float32Array): ArrayBuffer {
  const pcm = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) pcm[i] = Math.max(-1, Math.min(1, samples[i] ?? 0)) * 0x7fff;
  return pcm.buffer;
}

function rms(frame: Float32Array): number {
  let sum = 0;
  for (const sample of frame) sum += sample * sample;
  return Math.sqrt(sum / Math.max(1, frame.length));
}

function concat(frames: Float32Array[]): Float32Array {
  const out = new Float32Array(frames.reduce((total, frame) => total + frame.length, 0));
  let offset = 0;
  for (const frame of frames) {
    out.set(frame, offset);
    offset += frame.length;
  }
  return out;
}

/**
 * Feed it microphone samples as they arrive; it calls `onPiece` with 16 kHz audio each time you pause.
 * Silence on its own is never sent (Whisper tends to invent words for silence).
 */
export class SpeechSegmenter {
  private readonly frameSize: number;
  private pending: number[] = [];
  private preroll: Float32Array[] = [];
  private piece: Float32Array[] | null = null;
  private speechMs = 0;
  private silenceMs = 0;
  /** Estimated background noise level; speech has to be clearly louder. */
  private floor = MIN_SPEECH_LEVEL;

  constructor(
    private readonly sampleRate: number,
    private readonly onPiece: (audio16k: Float32Array) => void,
  ) {
    this.frameSize = Math.round((sampleRate * FRAME_MS) / 1000);
  }

  push(samples: Float32Array): void {
    for (const sample of samples) this.pending.push(sample);
    while (this.pending.length >= this.frameSize) {
      this.frame(Float32Array.from(this.pending.splice(0, this.frameSize)));
    }
  }

  /** Ends the current piece (on stop); sends it if it holds speech. */
  flush(): void {
    const piece = this.piece;
    this.piece = null;
    if (piece && this.speechMs >= MIN_SPEECH_MS) this.onPiece(resampleTo16k(concat(piece), this.sampleRate));
    this.speechMs = 0;
    this.silenceMs = 0;
  }

  private frame(frame: Float32Array): void {
    const level = rms(frame);
    const speaking = level > Math.max(MIN_SPEECH_LEVEL, this.floor * 2.5);
    if (!speaking) this.floor = this.floor * 0.95 + level * 0.05;

    if (!this.piece) {
      if (!speaking) {
        this.preroll.push(frame);
        if (this.preroll.length * FRAME_MS > PREROLL_MS) this.preroll.shift();
        return;
      }
      this.piece = [...this.preroll];
      this.preroll = [];
    }
    this.piece.push(frame);
    if (speaking) {
      this.speechMs += FRAME_MS;
      this.silenceMs = 0;
    } else {
      this.silenceMs += FRAME_MS;
    }
    if (this.silenceMs >= PAUSE_MS || this.piece.length * FRAME_MS >= MAX_PIECE_MS) this.flush();
  }
}

/** Whisper marks non-speech as "[BLANK_AUDIO]", "(music)" and the like; those are not words. */
export function cleanTranscript(text: string): string {
  return text
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
