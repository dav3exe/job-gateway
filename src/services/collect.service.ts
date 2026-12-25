import type { Logger } from 'pino';
import { collectorFor, listingHash, sameJobKey, type CollectedListing, type FeedReader, type FeedSource } from '../lib/collectors.js';
import type { GatewayEvents } from '../lib/events.js';
import { guardedFetch, type GuardedFetchOptions, type GuardedResponse } from '../lib/guarded-fetch.js';
import type { PrismaClient } from '../lib/prisma.js';
import { sweepInfo, wantsSweep, type SweepFields } from '../lib/sweep.js';
import { normalizeWebUrl } from '../lib/url.js';

/** The biggest feed seen is We Work Remotely's full-stack category, about 4 MB of RSS. */
const FEED_MAX_BYTES = 8 * 1_048_576;
const FEED_TIMEOUT_MS = 30_000;
/** Collectors that read the site's whole feed in one go (no paging that stops early), so a listing missing from it may be gone. */
const WHOLE_FEEDS = new Set(['remoteok', 'workingnomads']);
/** A listing missing from a whole feed is removed only once it is this old: a feed may list only its newest jobs. */
const STALE_LISTING_DAYS = 30;

export type Fetcher = (url: string, options: GuardedFetchOptions) => Promise<GuardedResponse>;

/** The source fields that decide who sweeps it this round. */
export interface CollectFields extends SweepFields {
  url: string;
  collectedAt: Date | null;
  collectFailed: boolean;
  /** The owner's choice: false is "Your agent only", where the gateway never reads the site. */
  gatewayHelp: boolean;
}

/**
 * Whether the gateway reads this site itself this round: the owner lets it help, it has a feed collector, and
 * the gateway has not already failed this round (a failure hands the round to the agent until the agent's
 * check, or the owner's Sweep now, starts the next one).
 */
export function collectedByGateway(source: CollectFields, now = new Date()): boolean {
  if (!source.gatewayHelp || !collectorFor(source.url)) return false;
  if (!source.collectFailed || !source.collectedAt) return true;
  const due = sweepInfo(source, now).nextDueAt;
  return due !== null && source.collectedAt < new Date(due);
}

/** The gateway would read this site, but its read failed this round, so the agent sweeps it instead. */
export function handedBack(source: CollectFields, now = new Date()): boolean {
  return source.gatewayHelp && collectorFor(source.url) !== null && source.collectFailed && !collectedByGateway(source, now);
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
    private readonly wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  ) {}

  /** Every enabled site the gateway reads that is due now, one after another. Called once a minute. */
  async collectDue(now = new Date()): Promise<CollectResult[]> {
    const sources = await this.prisma.source.findMany({ where: { enabled: true } });
    const results: CollectResult[] = [];
    for (const source of sources) {
      if (!wantsSweep(sweepInfo(source, now).state) || !collectedByGateway(source, now)) continue;
      // One site that cannot even record its failure must not stop the others.
      try {
        results.push(await this.collect(source.id, now));
      } catch (error) {
        this.logger.error({ sourceId: source.id, err: error }, 'Collecting a job feed failed');
      }
    }
    return results;
  }

  /** Reads one site's feed now. A failure is recorded on the site (its note says why) and never thrown. */
  async collect(sourceId: string, now = new Date()): Promise<CollectResult> {
    const source = await this.prisma.source.findUniqueOrThrow({ where: { id: sourceId } });
    if (!source.gatewayHelp) return { ok: false, read: 0, added: 0, note: 'The owner chose your agent only for this site; the gateway does not read it.' };
    const collector = collectorFor(source.url);
    if (!collector) return { ok: false, read: 0, added: 0, note: 'The gateway cannot read this site; the agent sweeps it.' };
    let listings: CollectedListing[];
    let added: number;
    const notes: string[] = [];
    try {
      listings = await collector.read(source, await this.reader(source, notes));
      // A failed save fails the round like a failed read, so the site waits for its next round instead of every minute.
      added = await this.save(sourceId, listings, now, WHOLE_FEEDS.has(collector.id));
    } catch (error) {
      // The owner reads this note too, so it says what happened; the watcher's line tells the agent what to do.
      const note = `The gateway could not read ${collector.siteName}'s feed: ${error instanceof Error ? error.message : 'unknown error'}`;
      this.logger.warn({ sourceId, collector: collector.id, err: error }, 'Reading a job feed failed');
      await this.prisma.source.update({ where: { id: sourceId }, data: { collectedAt: now, collectFailed: true, collectNote: note } });
      return { ok: false, read: 0, added: 0, note };
    }
    const note =
      listings.length === 0
        ? `${collector.siteName}'s search found no listings for what this site is set to look for.`
        : `Read ${String(listings.length)} listings from ${collector.siteName}'s feed; ${String(added)} new.`;
    const fullNote = [note, ...notes].join(' ').slice(0, 1000);
    await this.prisma.source.update({
      where: { id: sourceId },
      data: { collectedAt: now, collectFailed: false, collectNote: fullNote, lastCheckedAt: now, lastCheckNote: fullNote, needsOwner: false, sweepRequestedAt: null },
    });
    // Nothing new: the agent is not woken at all, which is the point of reading the feed here.
    if (added > 0) this.events?.emit('listings.new', { sourceId, name: source.name, count: added });
    return { ok: true, read: listings.length, added, note: fullNote };
  }

  /** The collector's way to the site: guarded fetches, and the listings this source already has (to stop paging). */
  private async reader(source: FeedSource & { id: string }, notes: string[]): Promise<FeedReader> {
    const known = new Set((await this.prisma.sourceListing.findMany({ where: { sourceId: source.id }, select: { urlKey: true } })).map((row) => row.urlKey));
    return {
      firstRead: known.size === 0,
      wait: this.wait,
      note: (text) => notes.push(text),
      getText: async (url, accept) => {
        const response = await this.fetcher(url, { accept, maxBytes: FEED_MAX_BYTES, timeoutMs: FEED_TIMEOUT_MS });
        if (response.status !== 200) throw new Error(`the feed answered ${String(response.status)}.`);
        return response.body.toString('utf8');
      },
      isKnown: (url) => {
        const key = normalizeWebUrl(url);
        return key !== null && known.has(key);
      },
    };
  }

  /**
   * Saves the listings: new ones as "new", ones already reported as jobs (before W1, by the agent) as
   * "reported", and seen ones only get lastSeenAt and their latest text. Expired ones are never offered and are
   * removed, and so are old new ones a whole feed no longer has. Returns how many are new.
   */
  private async save(sourceId: string, listings: CollectedListing[], now: Date, wholeFeed: boolean): Promise<number> {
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
      const fields = {
        url: listing.url,
        title: listing.title,
        company: listing.company,
        location: listing.location,
        description: listing.description,
        postedAt: listing.postedAt,
        expiresAt: listing.expiresAt,
        details: Object.keys(listing.details).length > 0 ? JSON.stringify(listing.details) : null,
        sameJobKey: sameJobKey(listing),
        contentHash: listingHash(listing),
      };
      const existing = known.get(urlKey);
      if (existing) {
        // Most of a feed is the same as last time: those only get lastSeenAt, in one update below.
        if (existing.contentHash === fields.contentHash) unchanged.push(existing.id);
        else await this.prisma.sourceListing.update({ where: { id: existing.id }, data: { ...fields, lastSeenAt: now } });
        continue;
      }
      // Already over: never offered (and Himalayas asks for expired jobs to be removed).
      if (listing.expiresAt && listing.expiresAt <= now) continue;
      const job = await this.prisma.jobPost.findUnique({ where: { url: urlKey }, select: { id: true } });
      await this.prisma.sourceListing.create({
        data: { sourceId, urlKey, ...fields, firstSeenAt: now, lastSeenAt: now, ...(job ? { state: 'reported', jobId: job.id, decidedAt: now } : {}) },
      });
      if (!job) added += 1;
    }
    if (unchanged.length > 0) await this.prisma.sourceListing.updateMany({ where: { id: { in: unchanged } }, data: { lastSeenAt: now } });
    // Expired listings go, except reported ones: their row links the job, which keeps its own copy.
    await this.prisma.sourceListing.deleteMany({ where: { sourceId, expiresAt: { lte: now }, state: { not: 'reported' } } });
    // Taken down from the site. Only listings nobody acted on go: reported and dismissed ones stay, like their jobs.
    if (wholeFeed) {
      const staleBefore = new Date(now.getTime() - STALE_LISTING_DAYS * 86_400_000);
      await this.prisma.sourceListing.deleteMany({ where: { sourceId, lastSeenAt: { lt: now }, firstSeenAt: { lt: staleBefore }, state: 'new', jobId: null } });
    }
    return added;
  }
}
