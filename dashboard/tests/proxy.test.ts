import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetMaintenanceAnswer } from '@/lib/maintenance';
import { proxy } from '@/proxy';

const SITE = 'https://app.example.com';

/** The proxy's answer to a signed-out call: no session cookie. */
const call = (path: string, { method = 'GET', headers = {} }: { method?: string; headers?: Record<string, string> } = {}) =>
  proxy(new NextRequest(`${SITE}${path}`, { method, headers }));

/** Let through to the page or route, which still checks for itself. */
const passed = (response: Response) => [response.status, response.headers.get('x-middleware-next')];

beforeEach(() => {
  forgetMaintenanceAnswer();
  vi.stubEnv('SESSION_SECRET', 'a-test-session-secret-of-more-than-32-characters');
  vi.stubEnv('MAINTENANCE_MODE', '');
  // The site's maintenance switch, which the proxy asks: off.
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({ on: false }))));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('proxy.ts for a signed-out visitor', () => {
  it('answers API routes with 401 and the error shape', async () => {
    for (const path of ['/api/account', '/api/agent-key', '/api/gateways', '/api/notifications', '/api/notifications/push', '/api/skills', '/api/captures/x/screenshot', '/api/v1/jobs', '/api/mcp', '/api/sync', '/api/sync/export']) {
      const response = await call(path);
      expect([path, response.status]).toEqual([path, 401]);
      expect(await response.json()).toEqual({ message: 'Sign in first.', code: 'UNAUTHORIZED' });
    }
  });

  it('sends pages to the sign-in page, remembering the page asked for', async () => {
    for (const path of ['/jobs', '/agent', '/sources', '/gateway', '/messages', '/search', '/profile', '/admin']) {
      const response = await call(path);
      expect([path, response.status, response.headers.get('location')]).toEqual([path, 307, `${SITE}/login?next=${encodeURIComponent(path)}`]);
    }
    expect((await call('/')).headers.get('location')).toBe(`${SITE}/login`);
    expect((await call('/jobs?status=new')).headers.get('location')).toBe(`${SITE}/login?next=${encodeURIComponent('/jobs?status=new')}`);
  });

  it('lets the open pages and routes through', async () => {
    for (const path of [
      '/login',
      '/testers',
      '/versions',
      '/privacy',
      '/maintenance',
      '/unsubscribe',
      '/api/auth/google/start',
      '/api/auth/google/callback',
      '/api/account-links/renew',
      '/api/daily-counts',
      '/api/notifications/unsubscribe',
      '/api/screenshot-uploads',
    ]) {
      expect([path, ...passed(await call(path))]).toEqual([path, 200, '1']);
    }
  });

  it('keeps Vercel’s daily cron reachable: the route checks its secret', async () => {
    expect(passed(await call('/api/cron/daily'))).toEqual([200, '1']);
    expect(passed(await call('/api/cron/daily', { headers: { authorization: 'Bearer anything' } }))).toEqual([200, '1']);
  });

  it('lets a call with a key through on the key routes only: the routes check the key', async () => {
    const headers = { authorization: 'Bearer anything' };
    for (const path of ['/api/mcp', '/api/v1/jobs', '/api/v1/sources', '/api/sync', '/api/sync/export']) {
      expect([path, ...passed(await call(path, { headers }))]).toEqual([path, 200, '1']);
    }
    for (const path of ['/api/account', '/api/gateways', '/api/agent-key']) expect([path, (await call(path, { headers })).status]).toEqual([path, 401]);
  });

  it('refuses a change another site asks for with 403, before the sign-in check', async () => {
    for (const path of ['/api/account', '/api/notifications/push', '/api/gateways']) {
      const response = await call(path, { method: 'POST', headers: { origin: 'https://evil.example' } });
      expect([path, response.status]).toEqual([path, 403]);
      expect(await response.json()).toMatchObject({ code: 'FORBIDDEN' });
    }
    // From this site, or with no Origin at all, it is the sign-in check that answers.
    expect((await call('/api/account', { method: 'POST', headers: { origin: SITE } })).status).toBe(401);
    expect((await call('/api/account', { method: 'POST' })).status).toBe(401);
  });

  it('sets the Content Security Policy on every answer', async () => {
    for (const path of ['/login', '/jobs', '/api/account']) expect([path, (await call(path)).headers.get('content-security-policy')]).toEqual([path, expect.stringContaining("default-src")]);
  });
});
