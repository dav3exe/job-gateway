import type { Logger } from 'pino';
import { collectorFor, listingHash, type CollectedListing, type Collector } from '../lib/collectors.js';
import type { GatewayEvents } from '../lib/events.js';
import { guardedFetch, type GuardedFetchOptions, type GuardedResponse } from '../lib/guarded-fetch.js';
import type { PrismaClient } from '../lib/prisma.js';
import { sweepInfo, wantsSweep, type SweepFields } from '../lib/sweep.js';
import { normalizeWebUrl } from '../lib/url.js';

/** A feed is one request per due site; the biggest seen (RemoteOK, about 100 jobs) is under 1 MB. */
const FEED_MAX_BYTES = 8 * 1_048_576;
const FEED_TIMEOUT_MS = 30_000;

export type Fetcher = (url: string, options: GuardedFetchOptions) => Promise<GuardedResponse>;

/** The source fields that decide who sweeps it this round. */
export interface CollectFields extends SweepFields {
  url: string;
  collectedAt: Date | null;
  collectFailed: boolean;
}

/**
 * Whether the gateway reads this site itself this round: it has a feed collector, and the gateway has not
 * already failed this round (a failure hands the round to the agent until the agent's check, or the owner's
 * Sweep now, starts the next one).
 */
export function collectedByGateway(source: CollectFields, now = new Date()): boolean {
  if (!collectorFor(source.url)) return false;
  if (!source.collectFailed || !source.collectedAt) return true;
  const due = sweepInfo(source, now).nextDueAt;
  return due !== null && source.collectedAt < new Date(due);
}

export interface CollectResult {
  ok: boolean;
  read: number;
  added: number;
  note: string;
}

/** The gateway reads job sites with a public feed (W1), keeps every listing, and tells the agent only of new ones. */
export class CollectService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly logger: Logger,
    private readonly events?: GatewayEvents,
    private readonly fetcher: Fetcher = guardedFetch,
  ) {}

  /** Every enabled site the gateway reads that is due now, one after another. Called once a minute. */
  async collectDue(now = new Date()): Promise<CollectResult[]> {
    const sources = await this.prisma.source.findMany({ where: { enabled: true } });
    const results: CollectResult[] = [];
    for (const source of sources) {
      if (!wantsSweep(sweepInfo(source, now).state) || !collectedByGateway(source, now)) continue;
      results.push(await this.collect(source.id, now));
    }
    return results;
  }

  /** Reads one site's feed now. A failure is recorded on the site (its note says why) and never thrown. */
  async collect(sourceId: string, now = new Date()): Promise<CollectResult> {
    const source = await this.prisma.source.findUniqueOrThrow({ where: { id: sourceId } });
    const collector = collectorFor(source.url);
    if (!collector) return { ok: false, read: 0, added: 0, note: 'The gateway cannot read this site; the agent sweeps it.' };
    let listings: CollectedListing[];
    try {
      listings = await this.read(collector);
    } catch (error) {
      const note = `The gateway could not read ${collector.siteName}'s feed: ${error instanceof Error ? error.message : 'unknown error'} Sweep the site yourself this time.`;
      this.logger.warn({ sourceId, collector: collector.id, err: error }, 'Reading a job feed failed');
      await this.prisma.source.update({ where: { id: sourceId }, data: { collectedAt: now, collectFailed: true, collectNote: note } });
      return { ok: false, read: 0, added: 0, note };
    }
    const added = await this.save(sourceId, listings, now);
    const note = `Read ${String(listings.length)} listings from ${collector.siteName}'s feed; ${String(added)} new.`;
    await this.prisma.source.update({
      where: { id: sourceId },
      data: { collectedAt: now, collectFailed: false, collectNote: note, lastCheckedAt: now, lastCheckNote: note, needsOwner: false, sweepRequestedAt: null },
    });
    // Nothing new: the agent is not woken at all, which is the point of reading the feed here.
    if (added > 0) this.events?.emit('listings.new', { sourceId, name: source.name, count: added });
    return { ok: true, read: listings.length, added, note };
  }

  private async read(collector: Collector): Promise<CollectedListing[]> {
    const response = await this.fetcher(collector.feedUrl, { accept: 'application/json', maxBytes: FEED_MAX_BYTES, timeoutMs: FEED_TIMEOUT_MS });
    if (response.status !== 200) throw new Error(`the feed answered ${String(response.status)}.`);
    let body: unknown;
    try {
      body = JSON.parse(response.body.toString('utf8'));
    } catch {
      throw new Error('the feed was not JSON.');
    }
    const listings = collector.parse(body);
    // A feed with no jobs at all means it changed or broke, not that the site has none.
    if (listings.length === 0) throw new Error('the feed had no listings the gateway could read.');
    return listings;
  }

  /**
   * Saves the listings: new ones as "new", ones already reported as jobs (before W1, by the agent) as
   * "reported", and seen ones only get lastSeenAt and their latest text. Returns how many are new.
   */
  private async save(sourceId: string, listings: CollectedListing[], now: Date): Promise<number> {
    let added = 0;
    const known = new Map(
      (await this.prisma.sourceListing.findMany({ where: { sourceId }, select: { id: true, urlKey: true, contentHash: true } })).map((row) => [row.urlKey, row]),
    );
    const seen = new Set<string>();
    const unchanged: string[] = [];
    for (const listing of listings) {
      const urlKey = normalizeWebUrl(listing.url);
      if (!urlKey || seen.has(urlKey)) continue;
      seen.add(urlKey);
      const fields = { url: listing.url, title: listing.title, company: listing.company, location: listing.location, description: listing.description, postedAt: listing.postedAt, contentHash: listingHash(listing) };
      const existing = known.get(urlKey);
      if (existing) {
        // Most of a feed is the same as last time: those only get lastSeenAt, in one update below.
        if (existing.contentHash === fields.contentHash) unchanged.push(existing.id);
        else await this.prisma.sourceListing.update({ where: { id: existing.id }, data: { ...fields, lastSeenAt: now } });
        continue;
      }
      const job = await this.prisma.jobPost.findUnique({ where: { url: urlKey }, select: { id: true } });
      await this.prisma.sourceListing.create({
        data: { sourceId, urlKey, ...fields, firstSeenAt: now, lastSeenAt: now, ...(job ? { state: 'reported', jobId: job.id, decidedAt: now } : {}) },
      });
      if (!job) added += 1;
    }
    if (unchanged.length > 0) await this.prisma.sourceListing.updateMany({ where: { id: { in: unchanged } }, data: { lastSeenAt: now } });
    return added;
  }
}
