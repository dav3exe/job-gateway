import { AppError, notFound } from '../lib/errors.js';
import { guardedFetch } from '../lib/guarded-fetch.js';
import { blockedReason, jobPostings, mainText, pageLinks, type PageLink, type PagePosting } from '../lib/page-text.js';
import type { PrismaClient } from '../lib/prisma.js';
import { DENY_ALL, isAllowed, robotsFromAnswer, type RobotsRules } from '../lib/robots.js';
import { normalizeWebUrl } from '../lib/url.js';
import type { Fetcher } from './collect.service.js';

/**
 * Help for sites the owner's agent sweeps itself (W1-3), so a sweep costs fewer turns and tokens without missing
 * jobs: which links on a list page are new (check_listing_urls), the listings it passed over (recorded with
 * report_source_check), and a page read by the gateway as short text (read_page) where the site's robots.txt allows.
 */

const ROBOTS_TTL_MS = 24 * 3_600_000;
const SEEN_KEEP_MS = 90 * 86_400_000;
const PAGE_MAX_BYTES = 3 * 1_048_576;
const PAGE_TIMEOUT_MS = 20_000;

export interface PassedOver {
  url: string;
  title?: string | undefined;
}

export interface UrlCheck {
  /** The addresses not seen before for this site, as sent, without repeats. Open only these. */
  new: string[];
  /** How many were already reported as jobs, read from the site's feed, or passed over. */
  seen: number;
  /** Addresses that are not web addresses. */
  invalid: number;
}

export type PageRead =
  | {
      status: 'ok';
      url: string;
      /** schema.org JobPosting data in the page, when it has any: usually all a job page needs. */
      postings: PagePosting[];
      /** The page's main text, when it has no JobPosting data. */
      text: string | null;
      truncated: boolean;
      /** Links to the same site outside its menus, each marked seen when it is a job already reported or passed over. */
      links: (PageLink & { seen: boolean })[];
      /** More links than the 150 sent: page through the site's own pages instead of assuming you saw them all. */
      linksTruncated: boolean;
    }
  /** Not read: open it in your browser as the owner would, or set needsOwner if it needs their sign-in. */
  | { status: 'not_allowed' | 'blocked' | 'needs_sign_in' | 'failed'; url: string; reason: string };

function siteHost(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

export class SweepHelpService {
  private readonly robots = new Map<string, { rules: RobotsRules; at: number }>();

  constructor(
    private readonly prisma: PrismaClient,
    private readonly fetcher: Fetcher = guardedFetch,
    private readonly now: () => number = Date.now,
  ) {}

  /** The site, if the owner lets the gateway help with it; "Your agent only" (W1-4) refuses every helper with 409. */
  private async source(id: string): Promise<{ id: string; url: string; enabled: boolean }> {
    const source = await this.prisma.source.findUnique({ where: { id }, select: { id: true, url: true, enabled: true, gatewayHelp: true } });
    if (!source) throw notFound('Source');
    if (!source.gatewayHelp) {
      throw new AppError(409, 'CONFLICT', 'The owner chose your agent only for this site: sweep it in your own browser, without the gateway.');
    }
    return { id: source.id, url: source.url, enabled: source.enabled };
  }

  /** Which keys are already known for the site: jobs with that address (from anywhere), its feed listings, passed-over ones. */
  private async seenKeys(sourceId: string, keys: string[]): Promise<Set<string>> {
    if (keys.length === 0) return new Set();
    const [jobs, listings, passed] = await Promise.all([
      this.prisma.jobPost.findMany({ where: { url: { in: keys } }, select: { url: true } }),
      this.prisma.sourceListing.findMany({ where: { sourceId, urlKey: { in: keys } }, select: { urlKey: true } }),
      this.prisma.seenListing.findMany({ where: { sourceId, urlKey: { in: keys } }, select: { urlKey: true } }),
    ]);
    return new Set([...jobs.flatMap((row) => (row.url ? [row.url] : [])), ...listings.map((row) => row.urlKey), ...passed.map((row) => row.urlKey)]);
  }

  async checkUrls(sourceId: string, urls: string[]): Promise<UrlCheck> {
    await this.source(sourceId);
    const keyed = new Map<string, string>();
    let invalid = 0;
    for (const url of urls) {
      const key = normalizeWebUrl(url);
      if (!key) invalid += 1;
      else if (!keyed.has(key)) keyed.set(key, url);
    }
    const seen = await this.seenKeys(sourceId, [...keyed.keys()]);
    const fresh = [...keyed].filter(([key]) => !seen.has(key)).map(([, url]) => url);
    return { new: fresh, seen: keyed.size - fresh.length, invalid };
  }

  /** The listings the agent looked at and passed over this sweep; rows older than 90 days go. */
  async recordPassedOver(sourceId: string, items: PassedOver[]): Promise<number> {
    await this.source(sourceId);
    const at = new Date(this.now());
    let recorded = 0;
    for (const item of items) {
      const urlKey = normalizeWebUrl(item.url);
      if (!urlKey) continue;
      await this.prisma.seenListing.upsert({
        where: { sourceId_urlKey: { sourceId, urlKey } },
        create: { sourceId, url: item.url, urlKey, title: item.title ?? null, seenAt: at },
        update: { seenAt: at, ...(item.title ? { title: item.title } : {}) },
      });
      recorded += 1;
    }
    await this.prisma.seenListing.deleteMany({ where: { seenAt: { lt: new Date(at.getTime() - SEEN_KEEP_MS) } } });
    return recorded;
  }

  private async rulesFor(origin: string): Promise<RobotsRules> {
    const cached = this.robots.get(origin);
    if (cached && this.now() - cached.at < ROBOTS_TTL_MS) return cached.rules;
    let rules: RobotsRules;
    try {
      const response = await this.fetcher(`${origin}/robots.txt`, { accept: 'text/plain', maxBytes: 512 * 1024, truncate: true, timeoutMs: 10_000 });
      rules = robotsFromAnswer(response.status, response.body.toString('utf8'));
    } catch {
      // No answer is no permission.
      rules = DENY_ALL;
    }
    this.robots.set(origin, { rules, at: this.now() });
    return rules;
  }

  /**
   * Reads one page of a site the agent sweeps: only on that site (its host or a subdomain), only where its
   * robots.txt allows, never past a bot check or sign-in.
   */
  async readPage(sourceId: string, target: string): Promise<PageRead> {
    const source = await this.source(sourceId);
    if (!source.enabled) throw new AppError(400, 'VALIDATION_ERROR', 'This source is turned off: the owner does not want it swept.');
    const host = siteHost(source.url);
    let url: URL;
    try {
      url = new URL(target);
    } catch {
      throw new AppError(400, 'VALIDATION_ERROR', 'Send a web address (https://...).');
    }
    const sameSite = (candidate: URL) => {
      const name = candidate.hostname.toLowerCase().replace(/^www\./, '');
      return host !== null && (name === host || name.endsWith(`.${host}`));
    };
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || !sameSite(url)) {
      throw new AppError(400, 'VALIDATION_ERROR', "read_page reads pages of this source's own site only.");
    }
    if (!isAllowed(await this.rulesFor(url.origin), `${url.pathname}${url.search}`)) {
      return { status: 'not_allowed', url: url.toString(), reason: "The site's robots.txt does not allow the gateway to read this page. Open it in your browser as the owner would." };
    }
    let response;
    try {
      response = await this.fetcher(url.toString(), { accept: 'text/html,application/xhtml+xml', maxBytes: PAGE_MAX_BYTES, truncate: true, timeoutMs: PAGE_TIMEOUT_MS });
    } catch (error) {
      return { status: 'failed', url: url.toString(), reason: `The page did not load: ${error instanceof Error ? error.message : 'unknown error'}` };
    }
    const html = response.body.toString('utf8');
    const finalUrl = response.url;
    if (response.status === 401 || response.status === 403 || response.status === 429) {
      return { status: 'blocked', url: url.toString(), reason: `The site refused the gateway (${String(response.status)}). Open it in your browser as the owner would; never try to get past a block.` };
    }
    if (!sameSite(finalUrl)) return { status: 'failed', url: url.toString(), reason: `The page sent the gateway to another site (${finalUrl.hostname}).` };
    // A redirect may land on a path (or a subdomain) that robots.txt keeps the gateway off: then the page is not used.
    if (finalUrl.toString() !== url.toString() && !isAllowed(await this.rulesFor(finalUrl.origin), `${finalUrl.pathname}${finalUrl.search}`)) {
      return { status: 'not_allowed', url: url.toString(), reason: `The page redirects to ${finalUrl.pathname}, which the site's robots.txt does not allow the gateway to read. Open it in your browser as the owner would.` };
    }
    const blocked = blockedReason(html, finalUrl);
    if (blocked) {
      return blocked.includes('sign-in')
        ? { status: 'needs_sign_in', url: url.toString(), reason: `${blocked} Ask the owner to sign in (report_source_check with needsOwner true).` }
        : { status: 'blocked', url: url.toString(), reason: `${blocked} Open it in your browser as the owner would; never try to get past it.` };
    }
    if (response.status !== 200) return { status: 'failed', url: url.toString(), reason: `The page answered ${String(response.status)}.` };
    const postings = jobPostings(html);
    const page = postings.length > 0 ? null : mainText(html);
    // A job page's own links are mostly menus: links come with list pages, where they are the point.
    const { links, truncated: linksTruncated } = postings.length > 0 ? { links: [], truncated: false } : pageLinks(html, finalUrl, sameSite);
    const seen = await this.seenKeys(source.id, links.flatMap((link) => normalizeWebUrl(link.url) ?? []));
    return {
      status: 'ok',
      url: finalUrl.toString(),
      postings,
      text: page?.text ?? null,
      truncated: page?.truncated ?? false,
      links: links.map((link) => ({ ...link, seen: seen.has(normalizeWebUrl(link.url) ?? '') })),
      linksTruncated,
    };
  }
}
