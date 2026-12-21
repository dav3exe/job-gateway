import { describe, expect, it } from 'vitest';
import { isCrossSiteWrite, oldAddressRedirect } from '@/lib/site-address';

const MAIN = 'https://jobgateway.dav3exe.dev';
const OLD_HOST = 'job-gateway-one.vercel.app';
const on = (path: string) => new URL(`https://${OLD_HOST}${path}`);

describe('moving pages from the old address', () => {
  it('sends a page on the old address to the same page on the main one', () => {
    expect(oldAddressRedirect(on('/jobs?status=new'), OLD_HOST, 'GET', MAIN)?.href).toBe(`${MAIN}/jobs?status=new`);
    expect(oldAddressRedirect(on('/'), 'Job-Gateway-One.vercel.app', 'HEAD', MAIN)?.href).toBe(`${MAIN}/`);
  });

  it('leaves API routes, other methods and other addresses where they are', () => {
    expect(oldAddressRedirect(on('/api/v1/jobs'), OLD_HOST, 'GET', MAIN)).toBeNull();
    expect(oldAddressRedirect(on('/api/account-links/renew'), OLD_HOST, 'POST', MAIN)).toBeNull();
    expect(oldAddressRedirect(on('/jobs'), OLD_HOST, 'POST', MAIN)).toBeNull();
    expect(oldAddressRedirect(new URL(`${MAIN}/jobs`), 'jobgateway.dav3exe.dev', 'GET', MAIN)).toBeNull();
    expect(oldAddressRedirect(on('/jobs'), 'job-gateway-git-preview-team.vercel.app', 'GET', MAIN)).toBeNull();
  });

  it('moves nothing until the site address names another https address', () => {
    expect(oldAddressRedirect(on('/jobs'), OLD_HOST, 'GET', null)).toBeNull();
    expect(oldAddressRedirect(on('/jobs'), OLD_HOST, 'GET', `https://${OLD_HOST}`)).toBeNull();
    expect(oldAddressRedirect(on('/jobs'), OLD_HOST, 'GET', 'http://127.0.0.1:4200')).toBeNull();
    expect(oldAddressRedirect(on('/jobs'), OLD_HOST, 'GET', 'not an address')).toBeNull();
  });
});

describe('changes another site asks for', () => {
  it('refuses an API change whose page is on another site, sibling subdomains included', () => {
    expect(isCrossSiteWrite('POST', '/api/v1/jobs/x/draft/approve', 'https://other.dav3exe.dev', MAIN)).toBe(true);
    expect(isCrossSiteWrite('DELETE', '/api/v1/sources/x', 'https://evil.example.com', MAIN)).toBe(true);
    expect(isCrossSiteWrite('PUT', '/api/v1/instructions/general', 'null', MAIN)).toBe(true);
  });

  it('lets this site, reads, non-browser calls and server actions through', () => {
    expect(isCrossSiteWrite('POST', '/api/v1/jobs/x/draft/approve', MAIN, MAIN)).toBe(false);
    expect(isCrossSiteWrite('GET', '/api/v1/jobs', 'https://evil.example.com', MAIN)).toBe(false);
    expect(isCrossSiteWrite('POST', '/api/cron/daily', null, MAIN)).toBe(false);
    expect(isCrossSiteWrite('POST', '/jobs', 'https://evil.example.com', MAIN)).toBe(false);
  });
});
