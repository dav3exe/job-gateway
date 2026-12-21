import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { opusSeconds } from '../../src/lib/ogg-opus.js';
import { oggPage, opusHead, silentOgg } from '../helpers/ogg.js';

/** A file with one page of the given audio packets. */
const fileOf = (...packets: number[][]) =>
  Buffer.concat([oggPage(0, [opusHead()]), oggPage(1, [Buffer.from('OpusTags')]), oggPage(2, packets.map((packet) => Uint8Array.from(packet)), { last: true })]);

describe('opusSeconds', () => {
  it('measures a real recording', () => {
    const tone = readFileSync(join(import.meta.dirname, '..', 'fixtures', 'tone-2s.ogg'));
    expect(opusSeconds(tone)).toBeCloseTo(2, 1);
  });

  it.each([
    ['SILK 60 ms', [0x58], 0.06],
    ['hybrid 10 ms', [0x60], 0.01],
    ['CELT 2.5 ms', [0x80], 0.0025],
    ['two CELT 20 ms frames', [0xf9], 0.04],
    ['a counted number of frames', [0xfb, 3], 0.06],
    ['no more than 120 ms in one packet', [0xfb, 48], 0.12],
    ['an empty packet as the longest possible', [], 0.12],
  ])('counts %s', (_name, packet, seconds) => {
    expect(opusSeconds(fileOf(packet))).toBeCloseTo(seconds, 6);
  });

  it('counts a packet that continues on the next page once', () => {
    const first = oggPage(2, [Buffer.alloc(255, 0x48)]);
    const file = Buffer.concat([oggPage(0, [opusHead()]), oggPage(1, [Buffer.from('OpusTags')]), first, oggPage(3, [Buffer.alloc(10)], { last: true })]);
    expect(opusSeconds(file)).toBeCloseTo(0.02, 6);
  });

  it('keeps counting after a page marked as the last', () => {
    expect(opusSeconds(Buffer.concat([silentOgg(3), silentOgg(4)]))).toBeCloseTo(7, 6);
  });

  it('refuses files it cannot measure', () => {
    const good = silentOgg(1);
    expect(() => opusSeconds(Buffer.from('not audio'))).toThrow('not an Ogg Opus');
    expect(() => opusSeconds(Buffer.concat([good, Buffer.from('junk'), good]))).toThrow('damaged');
    expect(() => opusSeconds(good.subarray(0, good.length - 1))).toThrow('damaged');
  });

  it('refuses a file with more than one stream', () => {
    const headers = (serial: number) => [oggPage(0, [opusHead()], { serial }), oggPage(1, [Buffer.from('OpusTags')], { serial })];
    const file = Buffer.concat([...headers(1), ...headers(2), oggPage(2, [Buffer.alloc(255, 0x48)], { serial: 1 }), oggPage(2, [Buffer.from([0x48])], { serial: 2 })]);
    expect(() => opusSeconds(file)).toThrow('more than one');
  });

  it('refuses more than two channels and other channel layouts', () => {
    expect(() => opusSeconds(silentOgg(1, { channels: 3 }))).toThrow('mono or stereo');
    expect(() => opusSeconds(silentOgg(1, { mappingFamily: 255 }))).toThrow('mono or stereo');
  });
});
