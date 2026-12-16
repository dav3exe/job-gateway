import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fillGeneratedKeys, GENERATED_KEYS, nodeVersionProblem, prepareEnvFile } from '../../src/lib/env-setup.js';

const fake = { AUTH_ENCRYPTION_KEY: () => 'enc-new', API_KEY: () => 'api-new', AGENT_API_KEY: () => 'agent-new' };

describe('fillGeneratedKeys', () => {
  it('fills only the empty secret keys and keeps every other line as it was', () => {
    const before = '# comment\r\nDATABASE_URL=file:./data/gateway.db\r\nAUTH_ENCRYPTION_KEY=\r\nAPI_KEY=already-set\r\nAGENT_API_KEY=\r\nTARGET_GROUP_NAME=\r\n';
    const { text, filled } = fillGeneratedKeys(before, fake);
    expect(filled).toEqual(['AUTH_ENCRYPTION_KEY', 'AGENT_API_KEY']);
    expect(text).toBe('# comment\r\nDATABASE_URL=file:./data/gateway.db\r\nAUTH_ENCRYPTION_KEY=enc-new\r\nAPI_KEY=already-set\r\nAGENT_API_KEY=agent-new\r\nTARGET_GROUP_NAME=\r\n');
  });

  it('changes nothing when every key is set', () => {
    const before = 'AUTH_ENCRYPTION_KEY=a\nAPI_KEY=b\nAGENT_API_KEY=c\n';
    expect(fillGeneratedKeys(before, fake)).toEqual({ text: before, filled: [] });
  });

  it('generates keys the gateway accepts: 32 bytes base64 for encryption, 32+ characters for API keys, all different', () => {
    const enc = GENERATED_KEYS.AUTH_ENCRYPTION_KEY();
    expect(Buffer.from(enc, 'base64')).toHaveLength(32);
    const api = GENERATED_KEYS.API_KEY();
    const agent = GENERATED_KEYS.AGENT_API_KEY();
    expect(api.length).toBeGreaterThanOrEqual(32);
    expect(agent.length).toBeGreaterThanOrEqual(32);
    expect(api).not.toBe(agent);
  });
});

describe('prepareEnvFile (step 1 of npm run setup)', () => {
  const example = ['# Comment kept as written', 'AUTH_ENCRYPTION_KEY=', 'API_KEY=', 'AGENT_API_KEY=', 'PORT=4100', ''].join('\n');
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'wag-setup-'));
    writeFileSync(join(root, '.env.example'), example);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('on an empty folder creates .env from the example, fills every secret key, and never shows a value', () => {
    const result = prepareEnvFile(root);

    const env = readFileSync(join(root, '.env'), 'utf8');
    expect(result.created).toBe(true);
    expect(result.filled).toEqual(['AUTH_ENCRYPTION_KEY', 'API_KEY', 'AGENT_API_KEY']);
    for (const key of result.filled) {
      const value = new RegExp(`^${key}=(.+)$`, 'm').exec(env)?.[1];
      expect(value?.length).toBeGreaterThanOrEqual(32);
      expect(result.messages.join('\n')).not.toContain(value);
    }
    expect(env).toContain('# Comment kept as written');
    expect(env).toContain('PORT=4100');
  });

  it('leaves an existing .env with its keys exactly as it was', () => {
    const existing = ['AUTH_ENCRYPTION_KEY=already-set-key', 'API_KEY=owner-key-kept', 'AGENT_API_KEY=agent-key-kept', 'PORT=4200', ''].join('\n');
    writeFileSync(join(root, '.env'), existing);

    const result = prepareEnvFile(root);

    expect(result).toMatchObject({ created: false, filled: [] });
    expect(readFileSync(join(root, '.env'), 'utf8')).toBe(existing);
    expect(result.messages).toEqual(['The secret keys were already set; left as they are.']);
  });
});

describe('nodeVersionProblem', () => {
  it('accepts 22.12 and newer', () => {
    for (const version of ['v22.12.0', 'v22.23.5', 'v24.0.0', 'v26.1.2']) expect(nodeVersionProblem(version)).toBeNull();
  });

  it('explains what to install for older versions', () => {
    for (const version of ['v20.19.0', 'v22.11.0', 'v18.20.4']) {
      expect(nodeVersionProblem(version)).toMatch(/needs 22\.12 or newer.*nodejs\.org/);
    }
  });
});
