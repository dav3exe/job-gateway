import type { SourceListing } from '../generated/prisma/client.js';
import type { ListingDetails } from '../lib/collectors.js';
import { decodeCursor, encodeCursor } from '../lib/cursor.js';
import { notFound } from '../lib/errors.js';
import type { PrismaClient } from '../lib/prisma.js';
import { matchingGroups, searchGroups } from '../lib/search-terms.js';
import type { Caller } from '../middleware/api-key.js';
import type { DismissListingsBody, ListListingsQuery, ReportListingBody } from '../schemas/api.schema.js';
import type { JobDto } from './job-dto.js';
import type { JobQueryService } from './job-query.service.js';

/** How much of the text a list row carries: enough to judge most listings, the rest is one get_listing away. */
const SNIPPET_CHARS = 400;

export interface ListingDto {
  id: string;
  sourceId: string;
  /** The site it came from, to name as the source. */
  sourceName: string;
  /** The listing's own page on the site. */
  url: string;
  title: string;
  company: string | null;
  location: string | null;
  postedAt: string | null;
  /** When the site stops listing it. Expired listings are not offered. */
  expiresAt: string | null;
  /** What the feed says besides the text: salary, jobType, tags, category, seniority, timezones, applyUrl. */
  details: ListingDetails;
  /** Which of the site's searchFor groups the listing mentions: a hint only, nothing is hidden because of it. */
  matches: string[];
  /** Other sites the same company and title were seen on (possibly the same job: check before reporting twice). */
  alsoOn: string[];
  /** new | reported | dismissed */
  state: string;
  /** The job made from it, once reported. */
  jobId: string | null;
  firstSeenAt: string;
  /** In lists: the start of the text (none with brief). From get_listing: all of it. */
  description: string;
  /** True when description is cut short. */
  truncated: boolean;
}

type Row = SourceListing & { source: { name: string; searchFor: string | null } };

function readDetails(text: string | null): ListingDetails {
  if (!text) return {};
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as ListingDetails) : {};
  } catch {
    return {};
  }
}

/** The text a match hint looks in: title, the feed's tags and category, and the listing text. */
function matchText(row: Row, details: ListingDetails): string {
  const extra = [details.tags, details.category, details.seniority].flat().filter((value): value is string => typeof value === 'string');
  return [row.title, ...extra, row.description].join('\n');
}

function toDto(row: Row, view: 'full' | 'snippet' | 'brief', alsoOn: string[] = []): ListingDto {
  const details = readDetails(row.details);
  const truncated = view === 'brief' || (view === 'snippet' && row.description.length > SNIPPET_CHARS);
  return {
    id: row.id,
    sourceId: row.sourceId,
    sourceName: row.source.name,
    url: row.url,
    title: row.title,
    company: row.company,
    location: row.location,
    postedAt: row.postedAt?.toISOString() ?? null,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    details,
    matches: matchingGroups(searchGroups(row.source.searchFor), matchText(row, details)),
    alsoOn,
    state: row.state,
    jobId: row.jobId,
    firstSeenAt: row.firstSeenAt.toISOString(),
    description: view === 'brief' ? '' : truncated ? `${row.description.slice(0, SNIPPET_CHARS).trimEnd()}…` : row.description,
    truncated,
  };
}

const withSource = { source: { select: { name: true, searchFor: true } } } as const;

/** A job's extracted holds at most 40 fields. */
const MAX_EXTRACTED = 40;

/** Listings the gateway read from job sites' feeds (W1), for the agent to judge: report the fitting ones, dismiss the rest. */
export class ListingService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly jobs: JobQueryService,
  ) {}

  /**
   * New listings, oldest first so a run works through them in the order they came; with the total waiting.
   * Expired ones are left out (the next round removes them).
   */
  async list(query: ListListingsQuery, now = new Date()): Promise<{ items: ListingDto[]; nextCursor: string | null; total: number }> {
    const where = {
      state: query.state,
      ...(query.sourceId ? { sourceId: query.sourceId } : {}),
      AND: [{ OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }],
    };
    const cursor = query.cursor ? decodeCursor(query.cursor) : undefined;
    const [rows, total] = await Promise.all([
      this.prisma.sourceListing.findMany({
        where: { ...where, ...(cursor ? { OR: [{ firstSeenAt: { gt: cursor.at } }, { firstSeenAt: cursor.at, id: { gt: cursor.id } }] } : {}) },
        orderBy: [{ firstSeenAt: 'asc' }, { id: 'asc' }],
        take: query.limit + 1,
        include: withSource,
      }),
      this.prisma.sourceListing.count({ where }),
    ]);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    const alsoOn = await this.alsoOn(page);
    return {
      items: page.map((row) => toDto(row, query.brief ? 'brief' : 'snippet', alsoOn.get(row.id))),
      nextCursor: rows.length > query.limit && last ? encodeCursor({ at: last.firstSeenAt, id: last.id }) : null,
      total,
    };
  }

  async get(id: string): Promise<ListingDto> {
    const row = await this.prisma.sourceListing.findUnique({ where: { id }, include: withSource });
    if (!row) throw notFound('Listing');
    return toDto(row, 'full', (await this.alsoOn([row])).get(row.id));
  }

  /** For each row, the other sites a listing with the same company and title came from. */
  private async alsoOn(rows: Row[]): Promise<Map<string, string[]>> {
    const keys = [...new Set(rows.flatMap((row) => (row.sameJobKey ? [row.sameJobKey] : [])))];
    const out = new Map<string, string[]>();
    if (keys.length === 0) return out;
    const others = await this.prisma.sourceListing.findMany({ where: { sameJobKey: { in: keys } }, select: { sourceId: true, sameJobKey: true, source: { select: { name: true } } } });
    for (const row of rows) {
      const names = others.filter((other) => other.sameJobKey === row.sameJobKey && other.sourceId !== row.sourceId).map((other) => other.source.name);
      if (names.length > 0) out.set(row.id, [...new Set(names)]);
    }
    return out;
  }

  /**
   * Makes a job from a listing, with its address, text and site, as report_job would. Safe to repeat: a listing
   * already reported returns its job. A dismissed listing can still be reported.
   */
  async report(id: string, body: ReportListingBody, caller: Caller): Promise<{ job: JobDto; created: boolean }> {
    const row = await this.prisma.sourceListing.findUnique({ where: { id } });
    if (!row) throw notFound('Listing');
    // The feed's details go on the job too; what the agent worked out wins, within extracted's 40 fields.
    const extracted: Record<string, string | number | boolean | null | string[]> = { ...body.extracted };
    const fromFeed: ListingDetails = { ...readDetails(row.details), ...(row.expiresAt ? { expiresAt: row.expiresAt.toISOString() } : {}) };
    for (const [key, value] of Object.entries(fromFeed)) {
      if (Object.keys(extracted).length >= MAX_EXTRACTED) break;
      if (!(key in extracted)) extracted[key] = value;
    }
    const result = await this.jobs.create(
      {
        url: row.url,
        title: row.title,
        ...(row.company ? { company: row.company } : {}),
        ...(row.location ? { location: row.location } : {}),
        description: row.description,
        ...(row.postedAt ? { postedAt: row.postedAt } : {}),
        sourceId: row.sourceId,
        status: body.status,
        ...(body.note !== undefined ? { note: body.note } : {}),
        ...(Object.keys(extracted).length > 0 ? { extracted } : {}),
      },
      caller,
      { website: true },
    );
    await this.prisma.sourceListing.update({ where: { id }, data: { state: 'reported', jobId: result.job.id, decidedAt: new Date() } });
    return result;
  }

  /** The agent judged these not worth a job: they are not offered again. Listings already reported stay reported. */
  async dismiss(body: DismissListingsBody): Promise<{ dismissed: number }> {
    const { count } = await this.prisma.sourceListing.updateMany({
      where: { id: { in: body.ids }, state: 'new' },
      data: { state: 'dismissed', decidedAt: new Date() },
    });
    if (count === 0 && (await this.prisma.sourceListing.count({ where: { id: { in: body.ids } } })) === 0) throw notFound('Listing');
    return { dismissed: count };
  }
}
