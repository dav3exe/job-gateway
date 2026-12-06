import { describe, expect, it } from 'vitest';
import { cosine, fromBytes, toBytes } from '../../src/services/embedding.service.js';
import { resampleTo16k, toMono } from '../../src/services/transcription.service.js';

describe('audio conversion for Whisper', () => {
  it('turns 48 kHz into 16 kHz by averaging groups of three samples', () => {
    const input = new Float32Array([0, 0.3, 0.6, 1, 1, 1, -1, -1, -1]);

    const out = resampleTo16k(input, 48_000);

    expect(Array.from(out).map((value) => Number(value.toFixed(4)))).toEqual([0.3, 1, -1]);
  });

  it('keeps one second of audio as one second', () => {
    expect(resampleTo16k(new Float32Array(48_000), 48_000)).toHaveLength(16_000);
  });

  it('averages stereo to mono and passes mono through', () => {
    const left = new Float32Array([1, 0]);
    const right = new Float32Array([0, 1]);

    expect(Array.from(toMono([left, right]))).toEqual([0.5, 0.5]);
    expect(toMono([left])).toBe(left);
    expect(toMono([])).toHaveLength(0);
  });
});

describe('embedding storage and similarity', () => {
  it('stores a vector as bytes and reads back the same numbers', () => {
    const vector = new Float32Array([0.25, -0.5, 0.125]);

    expect(Array.from(fromBytes(toBytes(vector)))).toEqual([0.25, -0.5, 0.125]);
  });

  it('scores identical normalised vectors 1, opposite -1, unrelated 0', () => {
    const a = new Float32Array([1, 0]);

    expect(cosine(a, new Float32Array([1, 0]))).toBe(1);
    expect(cosine(a, new Float32Array([-1, 0]))).toBe(-1);
    expect(cosine(a, new Float32Array([0, 1]))).toBe(0);
  });
});
