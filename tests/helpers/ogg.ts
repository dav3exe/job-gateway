/** One Ogg page holding whole packets of under 255 bytes. */
export function oggPage(sequence: number, packets: Uint8Array[], options: { granule?: number; last?: boolean; serial?: number } = {}): Buffer {
  const header = Buffer.alloc(27);
  header.write('OggS', 0, 'latin1');
  header[5] = (sequence === 0 ? 2 : 0) | (options.last ? 4 : 0);
  header.writeBigInt64LE(BigInt(options.granule ?? 0), 6);
  header.writeUInt32LE(options.serial ?? 1, 14);
  header.writeUInt32LE(sequence, 18);
  header[26] = packets.length;
  return Buffer.concat([header, Buffer.from(packets.map((packet) => packet.length)), ...packets]);
}

export function opusHead(channels = 1, mappingFamily = 0): Buffer {
  const head = Buffer.alloc(19);
  head.write('OpusHead', 0, 'latin1');
  head[8] = 1;
  head[9] = channels;
  head.writeUInt32LE(48_000, 12);
  head[18] = mappingFamily;
  return head;
}

/** 20 ms of silence: a SILK wideband packet with no payload. */
export const SILENT_20MS = Uint8Array.from([0x48]);

/** An Ogg Opus file of silent 20 ms packets; `granule` is the length its last page states, in 48 kHz samples. */
export function silentOgg(seconds: number, options: { granule?: number; channels?: number; mappingFamily?: number } = {}): Buffer {
  const total = seconds * 50;
  const pages = [oggPage(0, [opusHead(options.channels, options.mappingFamily)]), oggPage(1, [Buffer.from('OpusTags\0\0\0\0\0\0\0\0', 'latin1')])];
  for (let done = 0; done < total; done += 255) {
    const count = Math.min(255, total - done);
    const last = done + count === total;
    pages.push(oggPage(pages.length, Array<Uint8Array>(count).fill(SILENT_20MS), { granule: last ? (options.granule ?? total * 960) : (done + count) * 960, last }));
  }
  return Buffer.concat(pages);
}
