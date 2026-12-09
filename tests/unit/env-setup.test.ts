import { describe, expect, it } from 'vitest';
import { fillGeneratedKeys, GENERATED_KEYS } from '../../src/lib/env-setup.js';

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
