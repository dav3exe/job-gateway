import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { createSpeechTranscriber, MAX_VOICE_NOTE_SECONDS, splitForSpeech, SPEECH_RATE, type SpeechEngine } from '../../src/services/transcription.service.js';
import { silentLogger } from '../helpers/fixtures.js';
import { silentOgg } from '../helpers/ogg.js';

/** A 2 s, 440 Hz tone made with ffmpeg (Ogg/Opus, 48 kHz mono): real voice notes cannot be committed. */
const TONE = join(import.meta.dirname, '..', 'fixtures', 'tone-2s.ogg');

const seconds = (n: number, value = 0.5) => new Float32Array(Math.round(n * SPEECH_RATE)).fill(value);

function fakeEngine(language: () => string = () => 'en') {
  const engine = {
    recognize: vi.fn((samples: Float32Array) => Promise.resolve(`piece of ${String(samples.length)}`)),
    language: vi.fn(language),
  } satisfies SpeechEngine;
  return engine;
}

describe('splitForSpeech', () => {
  it('keeps audio of 30 s or less in one piece', () => {
    expect(splitForSpeech(seconds(30))).toHaveLength(1);
    expect(splitForSpeech(seconds(12))[0]).toHaveLength(12 * SPEECH_RATE);
  });

  it('returns no pieces for empty audio', () => {
    expect(splitForSpeech(new Float32Array(0))).toEqual([]);
  });

  it('splits long audio into pieces of at most 30 s that add up to the whole', () => {
    const audio = seconds(191);

    const pieces = splitForSpeech(audio);

    expect(pieces.length).toBeGreaterThanOrEqual(7);
    expect(pieces.every((piece) => piece.length <= 30 * SPEECH_RATE)).toBe(true);
    expect(pieces.reduce((sum, piece) => sum + piece.length, 0)).toBe(audio.length);
  });

  it('cuts in the quiet gap before the 30 s limit, not inside the speech', () => {
    const audio = seconds(40);
    // Silence from 27.0 s to 27.3 s, speech everywhere else.
    audio.fill(0, 27 * SPEECH_RATE, 27.3 * SPEECH_RATE);

    const [first] = splitForSpeech(audio);

    const cutSeconds = (first?.length ?? 0) / SPEECH_RATE;
    expect(cutSeconds).toBeGreaterThanOrEqual(27);
    expect(cutSeconds).toBeLessThanOrEqual(27.3);
  });
});

describe('createSpeechTranscriber', () => {
  it('transcribes dictation in pieces and joins them, without a language check', async () => {
    const engine = fakeEngine();
    const speech = createSpeechTranscriber(() => Promise.resolve(engine), silentLogger);

    const text = await speech.transcribePcm(seconds(45));

    expect(engine.recognize).toHaveBeenCalledTimes(2);
    expect(text.split(' piece').length).toBe(2);
    expect(engine.language).not.toHaveBeenCalled();
  });

  it('loads the engine once for many clips', async () => {
    const engine = fakeEngine();
    const load = vi.fn(() => Promise.resolve(engine));
    const speech = createSpeechTranscriber(load, silentLogger);

    await Promise.all([speech.transcribePcm(seconds(1)), speech.transcribePcm(seconds(2))]);

    expect(load).toHaveBeenCalledTimes(1);
  });

  it('tries to load the engine again after a failed load', async () => {
    const engine = fakeEngine();
    const load = vi.fn().mockRejectedValueOnce(new Error('model missing')).mockResolvedValue(engine);
    const speech = createSpeechTranscriber(load, silentLogger);

    await expect(speech.transcribePcm(seconds(1))).rejects.toThrow('model missing');
    await expect(speech.transcribePcm(seconds(1))).resolves.toContain('piece');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('keeps going after a failed clip', async () => {
    const engine = fakeEngine();
    engine.recognize.mockRejectedValueOnce(new Error('bad clip'));
    const speech = createSpeechTranscriber(() => Promise.resolve(engine), silentLogger);

    await expect(speech.transcribePcm(seconds(1))).rejects.toThrow('bad clip');
    await expect(speech.transcribePcm(seconds(1))).resolves.toContain('piece');
  });

  it('transcribes an English voice note after the language check', async () => {
    const engine = fakeEngine(() => 'en');
    const speech = createSpeechTranscriber(() => Promise.resolve(engine), silentLogger);

    const result = await speech.transcribe(TONE);

    expect(result).toEqual({ text: `piece of ${String(2 * SPEECH_RATE)}` });
    expect(engine.language).toHaveBeenCalledTimes(1);
  });

  it('does not transcribe a voice note in another language', async () => {
    const engine = fakeEngine(() => 'fr');
    const speech = createSpeechTranscriber(() => Promise.resolve(engine), silentLogger);

    const result = await speech.transcribe(TONE);

    expect(result).toEqual({ language: 'fr' });
    expect(engine.recognize).not.toHaveBeenCalled();
  });

  it('transcribes anyway when the language check fails', async () => {
    const engine = fakeEngine(() => {
      throw new Error('language model broken');
    });
    const speech = createSpeechTranscriber(() => Promise.resolve(engine), silentLogger);

    const result = await speech.transcribe(TONE);

    expect(result).toHaveProperty('text');
    expect(engine.recognize).toHaveBeenCalledTimes(1);
  });
});

describe('voice note length limit', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wag-voice-'));
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  function transcribeFile(bytes: Buffer) {
    const file = join(dir, 'note.ogg');
    writeFileSync(file, bytes);
    const decode = vi.fn(() => Promise.resolve({ channelData: [new Float32Array(48_000)], sampleRate: 48_000 }));
    const speech = createSpeechTranscriber(() => Promise.resolve(fakeEngine()), silentLogger, decode);
    return { decode, result: speech.transcribe(file) };
  }

  it('decodes a voice note as long as the limit', async () => {
    const { decode, result } = transcribeFile(silentOgg(MAX_VOICE_NOTE_SECONDS));

    await expect(result).resolves.toHaveProperty('text');
    expect(decode).toHaveBeenCalledTimes(1);
  });

  it('refuses a voice note over the limit without decoding it', async () => {
    const { decode, result } = transcribeFile(silentOgg(MAX_VOICE_NOTE_SECONDS + 1));

    await expect(result).rejects.toThrow('longer than 10 minutes');
    expect(decode).not.toHaveBeenCalled();
  });

  it('goes by the audio in the file, not the length the file states', async () => {
    const { decode, result } = transcribeFile(silentOgg(MAX_VOICE_NOTE_SECONDS + 1, { granule: 48_000 }));

    await expect(result).rejects.toThrow('longer than 10 minutes');
    expect(decode).not.toHaveBeenCalled();
  });
});
