import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { loadEnv } from '../src/config/env.js';

// The desktop app's own file (CommonJS, its own tsconfig), loaded at run time like import-gateway.test.ts.
const desktopModule = '../desktop/src/main/origins.ts';
const { HOSTED_DASHBOARD_ORIGINS, accountUrl, dashboardOrigins } = (await import(desktopModule)) as {
  HOSTED_DASHBOARD_ORIGINS: readonly string[];
  accountUrl: (runFromSource: boolean) => string;
  dashboardOrigins: (dataDir: string, runFromSource: boolean) => string[];
};

const MAIN = 'https://jobgateway.dav3exe.dev';
const OLD = 'https://job-gateway-one.vercel.app';
const folder = mkdtempSync(join(tmpdir(), 'wag-origins-'));
afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
});

describe('the hosted website the desktop app works with', () => {
  it('works for the main address only: the old one redirects its pages there', () => {
    expect(HOSTED_DASHBOARD_ORIGINS[0]).toBe(MAIN);
    expect(accountUrl(false)).toBe(MAIN);
    expect(dashboardOrigins(folder, false)).toEqual([MAIN]);
    expect(dashboardOrigins(folder, false)).not.toContain(OLD);
  });

  it('reads notices from the main address by default', () => {
    const env = loadEnv({ API_KEY: 'k'.repeat(32), AUTH_ENCRYPTION_KEY: Buffer.alloc(32).toString('base64') });
    expect(env.NOTICES_URL).toBe(MAIN);
  });
});
