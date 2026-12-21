const PAGE_HEADER_BYTES = 27;
const MAX_PACKET_MS = 120;

/** Milliseconds of audio in an Opus packet, from its first two bytes (RFC 6716, section 3.1). Never under what it decodes to. */
function packetMs(first: number | undefined, second: number | undefined): number {
  // An empty packet or a missing frame count is counted as the longest packet there is.
  if (first === undefined) return MAX_PACKET_MS;
  const config = first >> 3;
  const step = config & 3;
  let frameMs: number;
  if (config < 12) frameMs = [10, 20, 40, 60][step] ?? 60;
  else if (config < 16) frameMs = config % 2 === 0 ? 10 : 20;
  else frameMs = 2.5 * 2 ** step;
  const code = first & 3;
  if (code === 3 && second === undefined) return MAX_PACKET_MS;
  const frames = code === 0 ? 1 : code === 3 ? (second ?? 0) & 0x3f : 2;
  return Math.min(frames * frameMs, MAX_PACKET_MS);
}

/**
 * Seconds of audio in an Ogg Opus file, added up from its packets without decoding any of them. The length the
 * file states (the position on its last page) is not used: the decoder decodes every packet whatever that says.
 * Pages are read the way ogg-opus-decoder reads them (page 0 is the header, page 1 the tags, the rest audio), and
 * a file that decoder could read differently is refused, as is anything but mono or stereo.
 */
export function opusSeconds(bytes: Uint8Array): number {
  const file = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let ms = 0;
  let at = 0;
  // A packet that runs on into the next page: its first two bytes.
  let open: { first: number | undefined; second: number | undefined } | undefined;

  while (file.toString('latin1', at, at + 4) === 'OggS') {
    const segments = file[at + 26] ?? 0;
    const body = at + PAGE_HEADER_BYTES + segments;
    if (body > file.length || ((file[at + 5] ?? 0) & 0b1111_1000) !== 0) throw new Error('The audio file is damaged.');
    const sequence = file.readUInt32LE(at + 18);
    if (at === 0 && sequence !== 0) throw new Error('This is not an Ogg Opus file.');
    // The decoder follows each stream's unfinished packets separately; a voice note has one stream.
    if (file.readUInt32LE(at + 14) !== file.readUInt32LE(14)) throw new Error('The audio file has more than one stream.');

    let packetAt = body;
    let position = body;
    for (let i = 0; i < segments; i += 1) {
      const size = file[at + PAGE_HEADER_BYTES + i] ?? 0;
      position += size;
      if (size === 255 && i < segments - 1) continue;
      const packet = open ?? {
        first: position > packetAt ? file[packetAt] : undefined,
        second: position > packetAt + 1 ? file[packetAt + 1] : undefined,
      };
      open = size === 255 ? packet : undefined;
      if (!open && sequence > 1) ms += packetMs(packet.first, packet.second);
      packetAt = position;
    }
    if (position > file.length) throw new Error('The audio file is damaged.');

    if (sequence === 0) {
      if (position - body < 19 || file.toString('latin1', body, body + 8) !== 'OpusHead') throw new Error('This is not an Ogg Opus file.');
      const channels = file[body + 9] ?? 0;
      if (channels < 1 || channels > 2 || file[body + 18] !== 0) throw new Error('Only mono or stereo audio can be read.');
    }
    at = position;
  }

  if (at === 0) throw new Error('This is not an Ogg Opus file.');
  // The decoder skips over other bytes to a later page, so nothing after them may be left uncounted.
  if (file.includes('OggS', at, 'latin1')) throw new Error('The audio file is damaged.');
  return ms / 1000;
}
