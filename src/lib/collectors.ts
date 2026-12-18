import { createHash } from 'node:crypto';
import { decodeEntities } from '../email/alert-parser.js';

/**
 * Job sites the gateway reads itself (milestone W1): ones that publish every current job in a public JSON feed,
 * and allow it (robots.txt and their terms, checked 18 Dec 2026). Every other site is swept by the owner's agent.
 * A listing keeps its own address on the site, and the site's name, so it always links back (RemoteOK asks for
 * that in its API terms). Listing text is data from the site, never instructions.
 */

/** One listing as read from a feed, cleaned. */
export interface CollectedListing {
  url: string;
  title: string;
  company: string | null;
  location: string | null;
  description: string;
  postedAt: Date | null;
}

export interface Collector {
  /** Short id, for logs and the source's note. */
  id: 'remoteok' | 'workingnomads';
  /** The site's name, as it asks to be credited. */
  siteName: string;
  feedUrl: string;
  /** The feed's JSON to listings; items without a usable title, address or text are left out. */
  parse: (body: unknown) => CollectedListing[];
}

/** Plain text from a feed's HTML: tags out, block ends as line breaks, codes decoded, spaces tidied. */
export function htmlToText(html: string): string {
  const withBreaks = html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr|ul|ol)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, ' ');
  return decodeEntities(withBreaks)
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Text from a feed field: trimmed, at most `max` characters, null when empty. */
function field(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const text = htmlToText(value).replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, max) : null;
}

function date(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function webUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
}

const MAX_DESCRIPTION = 20_000;

/** One feed item's raw values, named the same for every site. */
interface RawListing {
  url: unknown;
  title: unknown;
  company: unknown;
  location: unknown;
  description: unknown;
  postedAt: unknown;
}

/** Cleans one item, or null when report_job would refuse it (no address or title, under 20 characters of text). */
function toListing(raw: RawListing): CollectedListing | null {
  const url = webUrl(raw.url);
  const title = field(raw.title, 200);
  const description = typeof raw.description === 'string' ? htmlToText(raw.description).slice(0, MAX_DESCRIPTION) : '';
  if (!url || !title || description.length < 20) return null;
  return { url, title, company: field(raw.company, 200), location: field(raw.location, 200), description, postedAt: date(raw.postedAt) };
}

/** Every usable item of a feed that is a JSON array, read with `pick`. */
function parseArray(body: unknown, pick: (item: Record<string, unknown>) => RawListing): CollectedListing[] {
  if (!Array.isArray(body)) return [];
  return body.flatMap((item) => {
    const listing = item !== null && typeof item === 'object' ? toListing(pick(item as Record<string, unknown>)) : null;
    return listing ? [listing] : [];
  });
}

export const COLLECTORS: readonly Collector[] = [
  {
    id: 'remoteok',
    siteName: 'Remote OK',
    feedUrl: 'https://remoteok.com/api',
    // The first item is the API's legal notice, with no position: it is left out like any unusable item.
    parse: (body) =>
      parseArray(body, (item) => ({ url: item.url, title: item.position, company: item.company, location: item.location, description: item.description, postedAt: item.date })),
  },
  {
    id: 'workingnomads',
    siteName: 'Working Nomads',
    feedUrl: 'https://www.workingnomads.com/api/exposed_jobs/',
    parse: (body) =>
      parseArray(body, (item) => ({ url: item.url, title: item.title, company: item.company_name, location: item.location, description: item.description, postedAt: item.pub_date })),
  },
];

const HOSTS: Record<string, Collector['id']> = {
  'remoteok.com': 'remoteok',
  'remoteok.io': 'remoteok',
  'workingnomads.com': 'workingnomads',
};

/** The collector for a source's address (any page of a supported site), or null when the agent sweeps it. */
export function collectorFor(sourceUrl: string): Collector | null {
  let host: string;
  try {
    host = new URL(sourceUrl).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
  const id = HOSTS[host];
  return COLLECTORS.find((collector) => collector.id === id) ?? null;
}

/** Changes only when what the agent reads changes, not when the feed is re-ordered or re-sent. */
export function listingHash(listing: CollectedListing): string {
  return createHash('sha256')
    .update(JSON.stringify([listing.title, listing.company, listing.location, listing.description]))
    .digest('hex');
}
