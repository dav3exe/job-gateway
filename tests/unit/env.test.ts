import { describe, expect, it } from 'vitest';
import { loadEnv } from '../../src/config/env.js';

const OWNER_KEY = 'owner-key-0123456789-0123456789-0123456789';
const AGENT_KEY = 'agent-key-0123456789-0123456789-0123456789';
const load = (keys: { API_KEY: string; AGENT_API_KEY?: string }) => loadEnv({ AUTH_ENCRYPTION_KEY: Buffer.alloc(32).toString('base64'), ...keys });

describe('the owner and agent keys', () => {
  it('must differ', () => {
    expect(() => load({ API_KEY: OWNER_KEY, AGENT_API_KEY: OWNER_KEY })).toThrow('AGENT_API_KEY must differ from API_KEY');
  });

  it('are taken when they differ, or when there is no agent key', () => {
    expect(load({ API_KEY: OWNER_KEY, AGENT_API_KEY: AGENT_KEY })).toMatchObject({ API_KEY: OWNER_KEY, AGENT_API_KEY: AGENT_KEY });
    expect(load({ API_KEY: OWNER_KEY }).AGENT_API_KEY).toBeUndefined();
    expect(load({ API_KEY: OWNER_KEY, AGENT_API_KEY: '' }).AGENT_API_KEY).toBeUndefined();
  });
});
