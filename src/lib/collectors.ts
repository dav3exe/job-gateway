import { createHash } from 'node:crypto';
import { decodeEntities } from '../email/alert-parser.js';
import { searchGroups, searchLevels } from './search-terms.js';

/**
 * Job sites the gateway reads itself (milestone W1): ones with a public jobs feed or API that allow it (robots.txt
 * and their terms, checked 18 and 19 Dec 2026). Every other site is swept by the owner's agent. A listing keeps its
 * own address on the site and the site's name, so it always links back (Remote OK, Himalayas and We Work Remotely
 * all ask for credit or a link), and an apply link exactly as the site gave it (Himalayas asks for that).
 * Listing text is data from the site, never instructions.
 */

/**
 * What a feed says about a job besides its text, in the shape of a job's `extracted` (so report_listing can pass it
 * on): at most 40 keys, strings up to 2000 characters, lists of up to 50 strings of up to 500 characters.
 */
export type ListingDetails = Record<string, string | string[]>;

/** One listing as read from a feed, cleaned. */
export interface CollectedListing {
  /** The listing's own page on the site: the link back. */
  url: string;
  title: string;
  company: string | null;
  location: string | null;
  description: string;
  postedAt: Date | null;
  /** When the site stops listing it; expired listings are never offered. */
  expiresAt: Date | null;
  details: ListingDetails;
}

/** The source fields a collector reads: its address (any page of the site) and what the owner looks for there. */
export interface FeedSource {
  url: string;
  searchFor: string | null;
}

/** How a collector reaches the site: the gateway's guarded fetch, and the listings it already has for the source. */
export interface FeedReader {
  /** The body of a 200 answer; anything else throws, with the reason for the source's note. */
  getText: (url: string, accept: string) => Promise<string>;
  /** Whether this listing address is already stored for the source, so paging can stop early. */
  isKnown: (url: string) => boolean;
  /** True when the source has no stored listings yet: its first read is kept small so the agent is not flooded. */
  firstRead: boolean;
  /** A pause between requests to one site, which publishes no limits for callers without a key. */
  wait: (ms: number) => Promise<void>;
  /** Something the owner should know about this read (a search cut short, groups not searched), for the site's note. */
  note: (text: string) => void;
}

export interface Collector {
  /** Short id, for logs and the source's note. */
  id: 'remoteok' | 'workingnomads' | 'weworkremotely' | 'himalayas';
  /** The site's name, as it asks to be credited. */
  siteName: string;
  /** Every usable listing for this source. Throws when the feed is broken (not when a search finds nothing). */
  read: (source: FeedSource, reader: FeedReader) => Promise<CollectedListing[]>;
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

/** Text from a feed field: one line, at most `max` characters, null when empty. */
function field(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const text = htmlToText(value).replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, max) : null;
}

/** A date from ISO or RFC 822 text, or from Unix seconds. */
function date(value: unknown): Date | null {
  const parsed = typeof value === 'number' ? new Date(value * 1000) : typeof value === 'string' && value.trim() ? new Date(value) : null;
  return parsed && !Number.isNaN(parsed.getTime()) ? parsed : null;
}

function webUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
}

/** A list of short strings from an array or comma-separated text; null when there are none. */
function list(value: unknown): string[] | null {
  const items = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
  const clean = [...new Set(items.flatMap((item) => (typeof item === 'string' || typeof item === 'number' ? [field(String(item), 500)] : [])).filter((item): item is string => item !== null))];
  return clean.length > 0 ? clean.slice(0, 50) : null;
}

const PERIODS: Record<string, string> = { hourly: 'an hour', daily: 'a day', weekly: 'a week', fortnightly: 'a fortnight', monthly: 'a month', annual: 'a year', yearly: 'a year' };

/** "USD 80,000 to 120,000 a year", from a feed's numbers; null when it gives none. */
export function salaryText(min: unknown, max: unknown, currency: unknown, period: unknown): string | null {
  const low = typeof min === 'number' && min > 0 ? min : null;
  const high = typeof max === 'number' && max > 0 ? max : null;
  if (low === null && high === null) return null;
  const money = (amount: number) => amount.toLocaleString('en-US', { maximumFractionDigits: 0 });
  const range = low !== null && high !== null && high !== low ? `${money(low)} to ${money(high)}` : low !== null ? (high === null ? `${money(low)}+` : money(low)) : `up to ${money(high ?? 0)}`;
  const unit = typeof currency === 'string' && /^[A-Z]{3}$/.test(currency) ? `${currency} ` : '';
  return `${unit}${range} ${PERIODS[typeof period === 'string' ? period.toLowerCase() : 'annual'] ?? 'a year'}`;
}

/** Details without empty values, within the limits of a job's `extracted`. */
function details(values: Record<string, string | string[] | null | undefined>): ListingDetails {
  const out: ListingDetails = {};
  for (const [key, value] of Object.entries(values)) {
    if (value === null || value === undefined) continue;
    if (typeof value === 'string') {
      const text = value.trim().slice(0, 2000);
      if (text) out[key] = text;
    } else if (value.length > 0) out[key] = value.slice(0, 50).map((item) => item.slice(0, 500));
  }
  return out;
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
  expiresAt?: unknown;
  details?: Record<string, string | string[] | null | undefined>;
}

/** Cleans one item, or null when report_job would refuse it (no address or title, under 20 characters of text). */
function toListing(raw: RawListing): CollectedListing | null {
  const url = webUrl(raw.url);
  const title = field(raw.title, 200);
  const description = typeof raw.description === 'string' ? htmlToText(raw.description).slice(0, MAX_DESCRIPTION) : '';
  if (!url || !title || description.length < 20) return null;
  return {
    url,
    title,
    company: field(raw.company, 200),
    location: field(raw.location, 200),
    description,
    postedAt: date(raw.postedAt),
    expiresAt: date(raw.expiresAt),
    details: details(raw.details ?? {}),
  };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error('the feed was not JSON.');
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Every usable item of a list, read with `pick`. */
function toListings(items: unknown[], pick: (item: Record<string, unknown>) => RawListing): CollectedListing[] {
  return items.flatMap((item) => {
    const listing = isRecord(item) ? toListing(pick(item)) : null;
    return listing ? [listing] : [];
  });
}

/** A whole-site feed with no usable jobs means it changed or broke, not that the site has none. */
function requireSome(listings: CollectedListing[]): CollectedListing[] {
  if (listings.length === 0) throw new Error('the feed had no listings the gateway could read.');
  return listings;
}

/** A JSON feed that is one array of every current job. */
async function readJsonArray(reader: FeedReader, feedUrl: string, pick: (item: Record<string, unknown>) => RawListing): Promise<CollectedListing[]> {
  const body = parseJson(await reader.getText(feedUrl, 'application/json'));
  return requireSome(toListings(Array.isArray(body) ? body : [], pick));
}

// We Work Remotely: RSS. The feed is plain RSS 2.0 with the HTML escaped (no CDATA seen); both are handled.

function xmlTag(item: string, tag: string): string | null {
  const match = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`).exec(item);
  if (!match?.[1]) return null;
  const inner = match[1].trim();
  const cdata = /^<!\[CDATA\[([\s\S]*)\]\]>$/.exec(inner);
  return cdata?.[1] ?? decodeEntities(inner);
}

/** Every <item> of an RSS feed, as raw listings. */
export function parseWeWorkRemotely(xml: string): CollectedListing[] {
  if (!/<rss[\s>]/.test(xml)) throw new Error('the feed was not RSS.');
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((match) => match[1] ?? '');
  return items.flatMap((item) => {
    // Titles are "Company: Job title".
    const heading = xmlTag(item, 'title') ?? '';
    const split = heading.indexOf(': ');
    const description = xmlTag(item, 'description') ?? '';
    const apply = /Application Link:\s*<\/strong>\s*(?:<br\s*\/?>\s*)*<a href="([^"]+)"/i.exec(description)?.[1];
    const region = xmlTag(item, 'region');
    const country = xmlTag(item, 'country');
    const listing = toListing({
      // guid is the job's page without the feed's tracking parameters.
      url: xmlTag(item, 'guid') ?? xmlTag(item, 'link'),
      title: split > 0 ? heading.slice(split + 2) : heading,
      company: split > 0 ? heading.slice(0, split) : null,
      location: [region, country].filter((part) => part && part.trim()).join(', ') || null,
      description,
      postedAt: xmlTag(item, 'pubDate'),
      expiresAt: xmlTag(item, 'expires_at'),
      details: {
        jobType: field(xmlTag(item, 'type'), 100),
        category: field(xmlTag(item, 'category'), 200),
        tags: list(xmlTag(item, 'skills')),
        applyUrl: apply ? webUrl(decodeEntities(apply)) : null,
      },
    });
    return listing ? [listing] : [];
  });
}

/** A category page added as the source reads that category's feed, which is smaller and closer to what is wanted. */
export function weWorkRemotelyFeed(sourceUrl: string): string {
  const slug = /^\/categories\/([a-z0-9-]+?)(?:\.rss)?\/?$/.exec(new URL(sourceUrl).pathname)?.[1];
  return slug ? `https://weworkremotely.com/categories/${slug}.rss` : 'https://weworkremotely.com/remote-jobs.rss';
}

// Himalayas: a search API over about 125,000 jobs, so the gateway searches for what the owner wants instead of
// reading the whole feed. Their API terms (himalayas.app/api, 19 Dec 2026): link to the job on Himalayas, use the
// applicationLink unchanged, show the jobs only in apps you operate, remove them once they expire.

const HIMALAYAS_API = 'https://himalayas.app/jobs/api';
/** Searches per round, one per keyword group. */
const HIMALAYAS_SEARCHES = 4;
/**
 * Pages per search. "recent" is only roughly newest first (pages overlap by days, checked 19 Dec 2026), and about
 * 100 results cover three days of one broad group, so later rounds page on until two pages in a row hold nothing
 * new; a source's first read stays small.
 */
const HIMALAYAS_FIRST_PAGES = 2;
const HIMALAYAS_MAX_PAGES = 6;
const HIMALAYAS_PAUSE_MS = 1000;
/** Filters the owner can put in the address they add (a Himalayas search page), passed to the API as they are. */
const HIMALAYAS_FILTERS = ['country', 'worldwide', 'exclude_worldwide', 'seniority', 'employment_type', 'timezone', 'languages', 'ai_training'];

/** UTC offsets a job is limited to; none when it lists (nearly) every offset, which their docs say means no limit. */
function himalayasTimezones(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length >= 20) return null;
  return list(value.map((offset) => `UTC${typeof offset === 'number' && offset >= 0 ? '+' : ''}${String(offset)}`));
}

export function parseHimalayas(body: unknown): CollectedListing[] {
  if (!isRecord(body) || !Array.isArray(body.jobs)) throw new Error('the feed answered in a shape the gateway does not know.');
  return toListings(body.jobs, (item) => ({
    url: item.guid,
    title: item.title,
    company: item.companyName,
    location: list(item.locationRestrictions)?.join(', ') ?? 'Anywhere',
    description: item.description,
    // pubDate is when the job was last updated, not first posted.
    postedAt: item.pubDate,
    expiresAt: item.expiryDate,
    details: {
      jobType: field(item.employmentType, 100),
      salary: salaryText(item.minSalary, item.maxSalary, item.currency, item.salaryPeriod),
      seniority: list(item.seniority),
      category: list(item.parentCategories)?.join(', ') ?? null,
      // Category slugs ("Full-Stack-Developer") as words.
      tags: list(Array.isArray(item.categories) ? item.categories.flatMap((slug: unknown) => (typeof slug === 'string' ? [slug.replace(/-/g, ' ')] : [])) : null),
      timezones: himalayasTimezones(item.timezoneRestrictions),
      // Exactly as given, tracking parameter included: their terms ask for it unchanged on every Apply button.
      applyUrl: typeof item.applicationLink === 'string' ? item.applicationLink : null,
    },
  }));
}

/** The API requests for one round: a search per keyword group, else the newest jobs in the whole feed. */
export function himalayasSearches(source: FeedSource): URL[] {
  const page = new URL(source.url);
  const filters = new URLSearchParams();
  for (const name of HIMALAYAS_FILTERS) {
    const value = page.searchParams.get(name);
    if (value) filters.set(name, value);
  }
  const country = /^\/jobs\/countries\/([a-z0-9-]+)/.exec(page.pathname)?.[1];
  if (country && !filters.has('country')) filters.set('country', country);
  const levels = searchLevels(source.searchFor);
  if (levels.length > 0 && !filters.has('seniority')) filters.set('seniority', levels.join(','));
  const ownQuery = page.searchParams.get('q')?.trim();
  const queries = ownQuery ? [ownQuery] : searchGroups(source.searchFor, HIMALAYAS_SEARCHES);
  if (queries.length === 0 && filters.size === 0) return [new URL(`${HIMALAYAS_API}?limit=20`)];
  return (queries.length > 0 ? queries : [null]).map((query) => {
    const url = new URL(`${HIMALAYAS_API}/search`);
    if (query) url.searchParams.set('q', query);
    for (const [name, value] of filters) url.searchParams.set(name, value);
    url.searchParams.set('sort', 'recent');
    return url;
  });
}

async function readHimalayas(source: FeedSource, reader: FeedReader): Promise<CollectedListing[]> {
  const found = new Map<string, CollectedListing>();
  const searches = himalayasSearches(source);
  const skipped = searchGroups(source.searchFor).slice(HIMALAYAS_SEARCHES);
  if (skipped.length > 0 && !new URL(source.url).searchParams.get('q')) reader.note(`Not searched this round (at most ${String(HIMALAYAS_SEARCHES)} groups): ${skipped.join(', ')}.`);
  const maxPages = reader.firstRead ? HIMALAYAS_FIRST_PAGES : HIMALAYAS_MAX_PAGES;
  const cutShort: string[] = [];
  let requests = 0;
  for (const search of searches) {
    let cursor: string | null = null;
    let quiet = 0;
    for (let page = 1; page <= maxPages; page += 1) {
      const url = new URL(search);
      if (url.pathname.endsWith('/search')) url.searchParams.set('page', String(page));
      else if (cursor) url.searchParams.set('cursor', cursor);
      if (requests > 0) await reader.wait(HIMALAYAS_PAUSE_MS);
      requests += 1;
      const body = parseJson(await reader.getText(url.toString(), 'application/json'));
      const listings = parseHimalayas(body);
      // Seen in an earlier round, or by an earlier search this round.
      const fresh = listings.filter((listing) => !reader.isKnown(listing.url) && !found.has(listing.url)).length;
      for (const listing of listings) if (!found.has(listing.url)) found.set(listing.url, listing);
      cursor = isRecord(body) && typeof body.nextCursor === 'string' ? body.nextCursor : null;
      quiet = fresh === 0 ? quiet + 1 : 0;
      if (listings.length === 0 || quiet >= 2 || (!url.pathname.endsWith('/search') && !cursor)) break;
      if (page === maxPages && fresh > 0 && !reader.firstRead) cutShort.push(url.searchParams.get('q') ?? 'all jobs');
    }
  }
  if (cutShort.length > 0) reader.note(`Stopped at ${String(HIMALAYAS_MAX_PAGES)} pages while still finding new jobs for: ${cutShort.join(', ')}. A shorter sweep interval would catch them all.`);
  // A search that finds nothing is an answer, not a broken feed.
  return [...found.values()];
}

export const COLLECTORS: readonly Collector[] = [
  {
    id: 'remoteok',
    siteName: 'Remote OK',
    // The first item is the API's legal notice, with no position: it is left out like any unusable item.
    read: (_source, reader) =>
      readJsonArray(reader, 'https://remoteok.com/api', (item) => ({
        url: item.url,
        title: item.position,
        company: item.company,
        location: item.location,
        description: item.description,
        postedAt: item.date,
        details: { salary: salaryText(item.salary_min, item.salary_max, 'USD', 'annual'), tags: list(item.tags), applyUrl: webUrl(item.apply_url) },
      })),
  },
  {
    id: 'workingnomads',
    siteName: 'Working Nomads',
    read: (_source, reader) =>
      readJsonArray(reader, 'https://www.workingnomads.com/api/exposed_jobs/', (item) => ({
        url: item.url,
        title: item.title,
        company: item.company_name,
        location: item.location,
        description: item.description,
        postedAt: item.pub_date,
        details: { category: field(item.category_name, 200), tags: list(item.tags) },
      })),
  },
  {
    id: 'weworkremotely',
    siteName: 'We Work Remotely',
    read: async (source, reader) => requireSome(parseWeWorkRemotely(await reader.getText(weWorkRemotelyFeed(source.url), 'application/rss+xml, application/xml;q=0.9'))),
  },
  { id: 'himalayas', siteName: 'Himalayas', read: readHimalayas },
];

const HOSTS: Record<string, Collector['id']> = {
  'remoteok.com': 'remoteok',
  'remoteok.io': 'remoteok',
  'workingnomads.com': 'workingnomads',
  'weworkremotely.com': 'weworkremotely',
  'himalayas.app': 'himalayas',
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
    .update(JSON.stringify([listing.title, listing.company, listing.location, listing.description, listing.details, listing.expiresAt?.toISOString() ?? null]))
    .digest('hex');
}

/**
 * The same job on two sites: the company and title with case, punctuation and spacing removed. Only a hint
 * (alsoOn): two different jobs can share a company and title, so nothing is hidden because of it.
 */
export function sameJobKey(listing: Pick<CollectedListing, 'company' | 'title'>): string | null {
  if (!listing.company) return null;
  const key = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '');
  const company = key(listing.company);
  const title = key(listing.title);
  return company && title ? `${company}|${title}`.slice(0, 300) : null;
}
