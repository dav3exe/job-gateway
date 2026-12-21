import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import * as files from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readScreenshot, screenshotType } from '../../src/lib/screenshot.js';

// The real functions, watched, so a test can say that none of them was called.
vi.mock('node:fs/promises', { spy: true });

const dir = mkdtempSync(join(tmpdir(), 'wag-screenshot-'));
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489', 'hex');

beforeEach(() => {
  vi.clearAllMocks();
});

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

  it.each([
    ['\\\\server', '\\\\127.0.0.1\\none\\form.png'],
    ['//server', '//127.0.0.1/none/form.png'],
    ['\\\\?\\', '\\\\?\\C:\\none\\form.png'],
    ['\\\\.\\', '\\\\.\\C:\\none\\form.png'],
    ['mixed slashes', '/\\127.0.0.1/none/form.png'],
  ])('refuses a network or device path (%s) without touching the file system', async (_name, path) => {
    expect(await readScreenshot(path)).toEqual({ ok: false, message: expect.stringContaining('network') as string });
    expect(files.realpath).not.toHaveBeenCalled();
    expect(files.stat).not.toHaveBeenCalled();
    expect(files.readFile).not.toHaveBeenCalled();
  });

  it('refuses a local path that leads to a network share, without reading it', async () => {
    vi.mocked(files.realpath).mockResolvedValueOnce('\\\\server\\share\\form.png');

    expect(await readScreenshot(join(dir, 'link.png'))).toEqual({ ok: false, message: expect.stringContaining('network') as string });
    expect(files.stat).not.toHaveBeenCalled();
    expect(files.readFile).not.toHaveBeenCalled();
  });

  it.runIf(process.platform === 'win32')('needs a drive letter on Windows', async () => {
    expect(await readScreenshot('\\??\\C:\\none\\form.png')).toMatchObject({ ok: false, message: expect.stringContaining('full path') as string });
    expect(files.realpath).not.toHaveBeenCalled();
  });
});
