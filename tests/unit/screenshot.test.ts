import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { readScreenshot, screenshotType } from '../../src/lib/screenshot.js';

const dir = mkdtempSync(join(tmpdir(), 'wag-screenshot-'));
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489', 'hex');

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('screenshots for attach_application', () => {
  it('takes PNG, JPEG and WebP by their bytes only', () => {
    expect(screenshotType(PNG)?.mime).toBe('image/png');
    expect(screenshotType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))?.mime).toBe('image/jpeg');
    expect(screenshotType(Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'latin1'))?.mime).toBe('image/webp');
    expect(screenshotType(Buffer.from('GIF89a', 'ascii'))).toBeNull();
    expect(screenshotType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
  });

  it('reads a good file, and refuses a relative path, a missing file, a non-image and one over 5 MB before uploading', async () => {
    const good = join(dir, 'form.png');
    writeFileSync(good, PNG);
    const read = await readScreenshot(good);
    expect(read).toMatchObject({ ok: true, mime: 'image/png' });

    expect(await readScreenshot('form.png')).toMatchObject({ ok: false, message: expect.stringContaining('full path') as string });
    expect(await readScreenshot(join(dir, 'missing.png'))).toMatchObject({ ok: false, message: expect.stringContaining('No file') as string });
    expect(await readScreenshot(dir)).toMatchObject({ ok: false });
    const fake = join(dir, 'fake.png');
    writeFileSync(fake, 'just text');
    expect(await readScreenshot(fake)).toMatchObject({ ok: false, message: expect.stringContaining('PNG, JPEG or WebP') as string });
    const big = join(dir, 'big.png');
    writeFileSync(big, Buffer.concat([PNG, Buffer.alloc(5 * 1_048_576)]));
    expect(await readScreenshot(big)).toMatchObject({ ok: false, message: expect.stringContaining('over 5 MB') as string });
  });
});
