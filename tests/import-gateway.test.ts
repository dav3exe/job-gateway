import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
// The desktop app's own file (CommonJS, its own tsconfig), loaded at run time like agent-instructions.test.ts.
const desktopModule = '../desktop/src/main/import-gateway.ts';
const { readImportSource } = (await import(desktopModule)) as { readImportSource: (folder: string) => { keys: { apiKey: string; agentApiKey: string } } };

const folder = mkdtempSync(join(tmpdir(), 'wag-import-'));
mkdirSync(join(folder, 'data'));
writeFileSync(join(folder, 'data', 'gateway.db'), '');

afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
});

describe('importing a gateway into the desktop app', () => {
  const owner = 'o'.repeat(40);
  const keysFrom = (agent: string) => {
    writeFileSync(join(folder, '.env'), `API_KEY=${owner}\nAGENT_API_KEY=${agent}\nAUTH_ENCRYPTION_KEY=${Buffer.alloc(32).toString('base64')}\n`);
    return readImportSource(folder).keys;
  };

  it('keeps the agent key', () => {
    expect(keysFrom('a'.repeat(40))).toMatchObject({ apiKey: owner, agentApiKey: 'a'.repeat(40) });
  });

  it('makes a new agent key when the old one is the owner key', () => {
    const keys = keysFrom(owner);

    expect(keys.apiKey).toBe(owner);
    expect(keys.agentApiKey).toMatch(/^[a-f0-9]{64}$/);
  });
});
