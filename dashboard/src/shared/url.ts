// Copied from src/lib/url.ts by scripts/copy-shared.mjs. Edit it there.
const TRACKING_PARAM = /^(utm_|fbclid$|gclid$|mc_|ref$|refid$|trk)/i;

/**
 * One spelling per web page, so the same listing reported twice is recognised: http(s) only,
 * lower-case host without "www.", no fragment, no tracking parameters, no trailing slash.
 * Returns null for anything that is not an http(s) URL (javascript:, data:, file:, ...).
 */
export function normalizeWebUrl(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (!url.hostname.includes('.')) return null;
  url.hash = '';
  url.username = '';
  url.password = '';
  url.hostname = url.hostname.toLowerCase().replace(/^www\./, '');
  for (const key of [...url.searchParams.keys()]) if (TRACKING_PARAM.test(key)) url.searchParams.delete(key);
  url.searchParams.sort();
  const text = url.toString();
  return url.search ? text : text.replace(/\/+$/, '');
}
