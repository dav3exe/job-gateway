import { NextRequest } from 'next/server';
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetMaintenanceAnswer, isAdminArea, maintenanceFromSite, maintenanceOn, openDuringMaintenance } from '@/lib/maintenance';
import { config, proxy } from '@/proxy';
import { readMaintenance, setMaintenance } from '@/services/maintenance.service';
import { createTestDb, type TestDb } from './helpers/test-db';

const SITE = 'https://jobgateway.example.test';
const answer = (on: boolean) => vi.fn(() => Promise.resolve(Response.json({ on })));

describe('the maintenance switch from the host', () => {
  it('is on for the usual yes words, in any case', () => {
    for (const value of ['1', 'true', 'TRUE', ' on ', 'yes']) expect(maintenanceOn(value)).toBe(true);
  });

  it('is off when unset, empty or anything else', () => {
    for (const value of [undefined, '', '0', 'false', 'off', 'no', 'maybe']) expect(maintenanceOn(value)).toBe(false);
  });
});

describe('what stays open during maintenance', () => {
  it('keeps the maintenance page, the admin area and Google sign-in', () => {
    expect(isAdminArea('/admin/skills')).toBe(true);
    expect(isAdminArea('/administrator')).toBe(false);
    for (const path of ['/maintenance', '/admin', '/admin/skills/new', '/api/auth/google/start', '/api/auth/google/callback']) expect(openDuringMaintenance(path)).toBe(true);
  });

  it('closes everything else, look-alikes included', () => {
    for (const path of ['/', '/jobs', '/login', '/versions', '/administrator', '/api/v1/jobs', '/api/sync', '/api/cron/daily', '/api/admin']) {
      expect(openDuringMaintenance(path)).toBe(false);
    }
  });
});

describe('asking the site whether it is on', () => {
  beforeEach(() => forgetMaintenanceAnswer());

  it('reads the answer and remembers it for ten seconds', async () => {
    const fetcher = answer(true);
    expect(await maintenanceFromSite(SITE, 1_000, fetcher)).toBe(true);
    expect(await maintenanceFromSite(SITE, 10_999, fetcher)).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(await maintenanceFromSite(SITE, 11_000, answer(false))).toBe(false);
  });

  it('counts any failure as off, so a broken check never shuts everyone out', async () => {
    expect(await maintenanceFromSite(SITE, 1_000, vi.fn(() => Promise.reject(new Error('down'))))).toBe(false);
    forgetMaintenanceAnswer();
    expect(await maintenanceFromSite(SITE, 1_000, vi.fn(() => Promise.resolve(new Response('oops', { status: 500 }))))).toBe(false);
    forgetMaintenanceAnswer();
    expect(await maintenanceFromSite(SITE, 1_000, vi.fn(() => Promise.resolve(Response.json({ on: 'yes' }))))).toBe(false);
  });
});

describe('proxy.ts when maintenance is off', () => {
  beforeEach(() => {
    forgetMaintenanceAnswer();
    vi.stubEnv('SESSION_SECRET', 'a-test-session-secret-of-more-than-32-characters');
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({ on: false }))));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('sends a signed-out visit to the admin area to the sign-in page as before', async () => {
    const admin = await proxy(new NextRequest(`${SITE}/admin`));
    expect(admin.headers.get('location')).toBe(`${SITE}/login?next=%2Fadmin`);
  });
});

describe('proxy.ts during maintenance', () => {
  beforeEach(() => {
    vi.stubEnv('MAINTENANCE_MODE', '1');
    vi.stubEnv('SESSION_SECRET', 'a-test-session-secret-of-more-than-32-characters');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('leaves the state route itself out, so the proxy can ask it', () => {
    expect(unstable_doesMiddlewareMatch({ config, url: '/api/maintenance' })).toBe(false);
    expect(unstable_doesMiddlewareMatch({ config, url: '/api/maintenance/other' })).toBe(true);
  });

  it('shows every page as the maintenance page, signed in or not', async () => {
    const response = await proxy(new NextRequest(`${SITE}/jobs?status=new`));
    expect(response.headers.get('x-middleware-rewrite')).toBe(`${SITE}/maintenance`);
    expect(response.headers.get('retry-after')).toBe('600');
  });

  it('refuses every API call with 503, keys or not', async () => {
    for (const path of ['/api/v1/jobs', '/api/sync', '/api/cron/daily']) {
      const response = await proxy(new NextRequest(`${SITE}${path}`, { headers: { authorization: 'Bearer anything' } }));
      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({ code: 'MAINTENANCE' });
    }
  });

  it('sends a signed-out visit to the admin area straight to Google sign-in, coming back there', async () => {
    const admin = await proxy(new NextRequest(`${SITE}/admin?tab=maintenance`));
    expect(admin.headers.get('x-middleware-rewrite')).toBeNull();
    expect(admin.headers.get('location')).toBe(`${SITE}/api/auth/google/start?next=%2Fadmin%3Ftab%3Dmaintenance`);
  });

  it('lets Google sign-in through to the usual checks', async () => {
    const signIn = await proxy(new NextRequest(`${SITE}/api/auth/google/start?next=%2Fadmin`));
    expect(signIn.status).toBe(200);
    expect(signIn.headers.get('x-middleware-next')).toBe('1');
  });
});

describe('the stored switch', () => {
  let test: TestDb;
  beforeAll(async () => {
    test = await createTestDb();
  });
  afterAll(() => test.close());
  beforeEach(() => test.reset());

  it('is off until an admin turns it on, and keeps when it changed', async () => {
    expect(await readMaintenance(test.db)).toEqual({ on: false, changedAt: null });
    const adminId = '0f7c3a52-1d2e-4c55-9a8b-6f1e2d3c4b5a';
    const on = await setMaintenance(test.db, true, adminId);
    expect(on.on).toBe(true);
    expect(await readMaintenance(test.db)).toEqual(on);
    expect((await setMaintenance(test.db, false, adminId)).on).toBe(false);
    expect((await readMaintenance(test.db)).on).toBe(false);
  });
});
