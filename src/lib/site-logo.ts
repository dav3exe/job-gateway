import { BlockedAddressError, guardedFetch, type GuardedFetchOptions, type GuardedResponse } from './guarded-fetch.js';
import { sniffImage } from './image-type.js';

/** Enough for any home page's head; the rest of the page is not needed. */
const PAGE_MAX_BYTES = 512 * 1024;
/** Logos are small; anything bigger is not kept. */
export const PICTURE_MAX_BYTES = 256 * 1024;

/** How the HTML says where its icon is: <link rel="icon">, "shortcut icon" or "apple-touch-icon". */
const LINK_TAG = /<link\b[^>]*>/gi;
const ATTRIBUTE = /([a-z-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;

function attributesOf(tag: string): Map<string, string> {
  const attributes = new Map<string, string>();
  for (const match of tag.matchAll(ATTRIBUTE)) {
    const name = match[1]?.toLowerCase();
    const value = match[2] ?? match[3] ?? match[4];
    if (name && value !== undefined) attributes.set(name, value.trim());
  }
  return attributes;
}

/**
 * The icon addresses a page names, best first (apple-touch-icon is usually the largest, then icon), each
 * resolved against the page's address, then /favicon.ico. SVG icons are left out (they are not kept).
 */
export function logoCandidates(html: string, pageUrl: URL): URL[] {
  const ranked: { url: URL; rank: number }[] = [];
  for (const match of html.matchAll(LINK_TAG)) {
    const attributes = attributesOf(match[0]);
    const rel = (attributes.get('rel') ?? '').toLowerCase().split(/\s+/);
    const href = attributes.get('href');
    if (!href || (attributes.get('type') ?? '').toLowerCase().includes('svg') || /\.svg(?:$|[?#])/i.test(href)) continue;
    const rank = rel.includes('apple-touch-icon') ? 0 : rel.includes('icon') ? 1 : -1;
    if (rank < 0) continue;
    try {
      ranked.push({ url: new URL(href, pageUrl), rank });
    } catch {
      // A broken href: skip it.
    }
  }
  const urls = ranked.sort((a, b) => a.rank - b.rank).map((entry) => entry.url);
  urls.push(new URL('/favicon.ico', pageUrl));
  const unique = new Map(urls.map((url) => [url.href, url] as const));
  return [...unique.values()];
}

export type Fetcher = (url: URL, options: GuardedFetchOptions) => Promise<GuardedResponse>;

/**
 * Fetches a website's logo from the site itself: its home page's icon links, else /favicon.ico. Returns
 * the picture, or null when the site has none that is a real picture, or its address is not allowed.
 * Rejects only when the home page cannot be reached (try again later).
 */
export async function fetchSiteLogo(siteUrl: string, fetcher: Fetcher = guardedFetch): Promise<Buffer | null> {
  const home = new URL('/', siteUrl);
  let candidates: URL[];
  try {
    const page = await fetcher(home, { maxBytes: PAGE_MAX_BYTES, accept: 'text/html' });
    const html = page.status >= 200 && page.status < 300 ? page.body.toString('utf8') : '';
    candidates = logoCandidates(html, page.url);
  } catch (error) {
    if (error instanceof BlockedAddressError) return null;
    // A page too large to read still has a favicon to try.
    if (!(error instanceof Error && error.name === 'TooLargeError')) throw error;
    candidates = [new URL('/favicon.ico', home)];
  }
  for (const candidate of candidates) {
    try {
      const response = await fetcher(candidate, { maxBytes: PICTURE_MAX_BYTES, accept: 'image/*' });
      if (response.status >= 200 && response.status < 300 && sniffImage(response.body)) return response.body;
    } catch {
      // One icon failing (missing, too large, blocked) is not the end: try the next.
    }
  }
  return null;
}
