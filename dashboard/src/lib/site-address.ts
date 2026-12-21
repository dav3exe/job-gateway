/**
 * The website's addresses. It lives at jobgateway.dav3exe.dev; the older Vercel address sends visitors there.
 * The desktop app trusts both (desktop/src/main/origins.ts), so installed copies keep working while they update.
 */
export const MAIN_SITE_ORIGIN = 'https://jobgateway.dav3exe.dev';

/** Older addresses of the live site. Their pages redirect to the main one; their /api/ routes keep answering. */
export const OLD_SITE_HOSTS: readonly string[] = ['job-gateway-one.vercel.app'];

/** PUBLIC_SITE_URL without a trailing slash, when it is a full https or local address; otherwise null. */
function publicSiteUrl(): string | null {
  const value = process.env.PUBLIC_SITE_URL?.trim().replace(/\/+$/, '');
  return value && URL.canParse(value) ? value : null;
}

/** Where links in emails, notifications and shared previews point: PUBLIC_SITE_URL, or the live site. */
export function siteUrl(): string {
  return publicSiteUrl() ?? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL ?? new URL(MAIN_SITE_ORIGIN).host}`;
}

/**
 * Where a page asked for on an old address should go instead, or null to serve it as it is. Only page loads move
 * (GET or HEAD, outside /api/): gateways and agents already installed call the old address's /api/ routes with their
 * keys, and a redirect to another site would drop those keys. Nothing moves until PUBLIC_SITE_URL names another https
 * address, so the switch is that one setting, made when the new address serves the site.
 */
export function oldAddressRedirect(url: URL, host: string | null, method: string, target = publicSiteUrl()): URL | null {
  if (method !== 'GET' && method !== 'HEAD') return null;
  if (!host || !OLD_SITE_HOSTS.includes(host.toLowerCase())) return null;
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return null;
  if (!target || !URL.canParse(target)) return null;
  const to = new URL(target);
  if (to.protocol !== 'https:' || OLD_SITE_HOSTS.includes(to.host.toLowerCase())) return null;
  return new URL(`${url.pathname}${url.search}`, to.origin);
}

/**
 * A browser asking another site's page to change something here with this site's sign-in cookie: refused. Other
 * subdomains of dav3exe.dev count as the same site to the cookie's SameSite rule, so the Origin header is checked
 * instead. A request with no Origin is not from a browser page and cannot carry the cookie, so it is left to the
 * route (cron, the gateway's renewal, one-click unsubscribe). Server actions are not under /api/: Next.js checks
 * their origin itself.
 */
export function isCrossSiteWrite(method: string, path: string, origin: string | null, ownOrigin: string): boolean {
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return false;
  if (path !== '/api' && !path.startsWith('/api/')) return false;
  if (origin === null) return false;
  return origin !== ownOrigin;
}
