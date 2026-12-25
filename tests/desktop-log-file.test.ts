import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
// The desktop app's own file (CommonJS, its own tsconfig), loaded at run time like desktop-versions.test.ts.
const desktopModule = '../desktop/src/main/log-file.ts';
const { LogFile } = (await import(desktopModule)) as {
  LogFile: new (path: string, maxBytes: number) => { write: (text: string) => void; close: () => Promise<void> };
};

const dirs: string[] = [];
function tempLog(): string {
  const dir = mkdtempSync(join(tmpdir(), 'desktop-log-'));
  dirs.push(dir);
  return join(dir, 'gateway.log');
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('desktop gateway log', () => {
  it('sets a full log aside and keeps every line in order', async () => {
    const path = tempLog();
    const log = new LogFile(path, 1_000);
    const lines = Array.from({ length: 150 }, (_, i) => `line ${String(i).padStart(3, '0')}\n`);
    for (const line of lines) log.write(line);
    await log.close();

    expect(existsSync(`${path}.1`)).toBe(true);
    expect(statSync(path).size).toBeLessThan(1_000);
    expect(statSync(`${path}.1`).size).toBeLessThanOrEqual(1_000);
    expect(readFileSync(`${path}.1`, 'utf8') + readFileSync(path, 'utf8')).toBe(lines.join(''));
  });

  it('sets aside a log left too big by an earlier run before writing to it', async () => {
    const path = tempLog();
    writeFileSync(path, 'x'.repeat(2_000));
    const log = new LogFile(path, 1_000);
    log.write('first\n');
    log.write('second\n');
    await log.close();

    expect(readFileSync(`${path}.1`, 'utf8')).toBe('x'.repeat(2_000));
    expect(readFileSync(path, 'utf8')).toBe('first\nsecond\n');
  });

  it('opens the file again after it was closed', async () => {
    const path = tempLog();
    const log = new LogFile(path, 1_000);
    log.write('before\n');
    await log.close();
    log.write('after\n');
    await log.close();

    expect(readFileSync(path, 'utf8')).toBe('before\nafter\n');
    expect(existsSync(`${path}.1`)).toBe(false);
  });
});
