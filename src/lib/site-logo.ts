import { BlockedAddressError, guardedFetch, TooLargeError, type GuardedFetchOptions, type GuardedResponse } from './guarded-fetch.js';
import { sniffImage } from './image-type.js';

/** Read at most this much of a home page: icon links sit in its head, which can follow a lot of inline CSS. */
const PAGE_MAX_BYTES = 512 * 1024;
/** Logos are small; anything bigger is not kept. */
export const PICTURE_MAX_BYTES = 256 * 1024;
/** Icons tried per site, /favicon.ico included: a page cannot make the gateway try thousands. */
const MAX_CANDIDATES = 5;
/** The whole logo fetch, page and icons together. */
const LOGO_DEADLINE_MS = 20_000;
/** A link tag longer than this is not an icon link worth reading. */
const MAX_TAG_LENGTH = 4096;

/**
 * The attributes of one tag's inside (`rel="icon" href=/a.png`), read in one pass. Plain scanning instead
 * of regular expressions, so a hostile page cannot make it slow.
 */
export function parseAttributes(tag: string): Map<string, string> {
  const attributes = new Map<string, string>();
  const isWhite = (char: string) => char === ' ' || char === '\n' || char === '\r' || char === '\t' || char === '\f';
  // Between attributes a slash counts as space (<link rel=icon href="/a.png" />); inside a value it does not.
  const isSpace = (char: string) => isWhite(char) || char === '/';
  let index = 0;
  while (index < tag.length) {
    while (index < tag.length && isSpace(tag.charAt(index))) index += 1;
    const nameStart = index;
    while (index < tag.length && !isSpace(tag.charAt(index)) && tag.charAt(index) !== '=') index += 1;
    const name = tag.slice(nameStart, index).toLowerCase();
    while (index < tag.length && isWhite(tag.charAt(index))) index += 1;
    if (tag.charAt(index) !== '=') {
      if (name) attributes.set(name, '');
      continue;
    }
    index += 1;
    while (index < tag.length && isWhite(tag.charAt(index))) index += 1;
    const quote = tag.charAt(index);
    let value: string;
    if (quote === '"' || quote === "'") {
      const end = tag.indexOf(quote, index + 1);
      value = tag.slice(index + 1, end === -1 ? tag.length : end);
      index = end === -1 ? tag.length : end + 1;
    } else {
      const valueStart = index;
      while (index < tag.length && !isWhite(tag.charAt(index))) index += 1;
      value = tag.slice(valueStart, index);
    }
    if (name && !attributes.has(name)) attributes.set(name, value.trim());
  }
  return attributes;
}

/** The inside of every <link ...> tag, found with indexOf in one pass over the page. */
function linkTags(html: string): string[] {
  // ASCII-only lower case keeps every character's position, so the offsets found here fit the original
  // text (toLowerCase turns some letters, such as İ, into two).
  const lower = html.replace(/[A-Z]/g, (letter) => letter.toLowerCase());
  const tags: string[] = [];
  let from = 0;
  for (;;) {
    const start = lower.indexOf('<link', from);
    if (start === -1) break;
    const after = lower.charAt(start + 5);
    const end = lower.indexOf('>', start);
    // No closing ">" anywhere after this: no later tag can be complete either.
    if (end === -1) break;
    if ((after === ' ' || after === '\n' || after === '\r' || after === '\t' || after === '/') && end - start <= MAX_TAG_LENGTH) {
      tags.push(html.slice(start + 5, end));
    }
    from = end + 1;
  }
  return tags;
}

/**
 * The icon addresses a page names, best first (apple-touch-icon is usually the largest, then icon), each
 * resolved against the page's address, then /favicon.ico; at most MAX_CANDIDATES. SVG icons are left out
 * (they are not kept).
 */
export function logoCandidates(html: string, pageUrl: URL): URL[] {
  const ranked: { url: URL; rank: number }[] = [];
  for (const tag of linkTags(html)) {
    const attributes = parseAttributes(tag);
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
  const named = ranked.sort((a, b) => a.rank - b.rank).map((entry) => entry.url);
  const unique = new Map(named.map((url) => [url.href, url] as const));
  const favicon = new URL('/favicon.ico', pageUrl);
  unique.delete(favicon.href);
  return [...[...unique.values()].slice(0, MAX_CANDIDATES - 1), favicon];
}

export type Fetcher = (url: URL, options: GuardedFetchOptions) => Promise<GuardedResponse>;

/**
 * Fetches a website's logo from the site itself: its home page's icon links, else /favicon.ico. Returns
 * the picture, or null when the site has none that is a real picture, or its address is not allowed.
 * Rejects when the site could not be asked properly (unreachable, too slow, a server error), so the saved
 * logo is kept and it is tried again later.
 */
export async function fetchSiteLogo(siteUrl: string, fetcher: Fetcher = guardedFetch, deadlineMs = LOGO_DEADLINE_MS): Promise<Buffer | null> {
  const signal = AbortSignal.timeout(deadlineMs);
  const home = new URL('/', siteUrl);
  let candidates: URL[];
  try {
    const page = await fetcher(home, { maxBytes: PAGE_MAX_BYTES, accept: 'text/html', truncate: true, signal });
    if (page.status >= 500) throw new Error(`The site answered ${String(page.status)}.`);
    const html = page.status >= 200 && page.status < 300 ? page.body.toString('utf8') : '';
    candidates = logoCandidates(html, page.url);
  } catch (error) {
    if (error instanceof BlockedAddressError) return null;
    throw error;
  }
  let temporaryFailure: unknown = null;
  for (const candidate of candidates) {
    if (signal.aborted) break;
    try {
      const response = await fetcher(candidate, { maxBytes: PICTURE_MAX_BYTES, accept: 'image/*', signal });
      if (response.status >= 200 && response.status < 300 && sniffImage(response.body)) return response.body;
      if (response.status >= 500) temporaryFailure = new Error(`The site answered ${String(response.status)}.`);
    } catch (error) {
      // Blocked or too large means this icon is not usable; anything else (timeout, network) may pass.
      if (!(error instanceof BlockedAddressError || error instanceof TooLargeError)) temporaryFailure = error;
    }
  }
  if (signal.aborted) throw new Error('The site took too long to give its logo.');
  if (temporaryFailure) throw temporaryFailure instanceof Error ? temporaryFailure : new Error('The logo could not be fetched.');
  return null;
}
