import type { SourceListing } from '../generated/prisma/client.js';
import { decodeCursor, encodeCursor } from '../lib/cursor.js';
import { notFound } from '../lib/errors.js';
import type { PrismaClient } from '../lib/prisma.js';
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
  /** new | reported | dismissed */
  state: string;
  /** The job made from it, once reported. */
  jobId: string | null;
  firstSeenAt: string;
  /** In lists: the start of the text. From get_listing: all of it. */
  description: string;
  /** True when description is cut short. */
  truncated: boolean;
}

type Row = SourceListing & { source: { name: string } };

function toDto(row: Row, full: boolean): ListingDto {
  const truncated = !full && row.description.length > SNIPPET_CHARS;
  return {
    id: row.id,
    sourceId: row.sourceId,
    sourceName: row.source.name,
    url: row.url,
    title: row.title,
    company: row.company,
    location: row.location,
    postedAt: row.postedAt?.toISOString() ?? null,
    state: row.state,
    jobId: row.jobId,
    firstSeenAt: row.firstSeenAt.toISOString(),
    description: truncated ? `${row.description.slice(0, SNIPPET_CHARS).trimEnd()}…` : row.description,
    truncated,
  };
}

const withSource = { source: { select: { name: true } } } as const;

/** Listings the gateway read from job sites' feeds (W1), for the agent to judge: report the fitting ones, dismiss the rest. */
export class ListingService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly jobs: JobQueryService,
  ) {}

  /** New listings, oldest first so a run works through them in the order they came; with the total waiting. */
  async list(query: ListListingsQuery): Promise<{ items: ListingDto[]; nextCursor: string | null; total: number }> {
    const where = { state: query.state, ...(query.sourceId ? { sourceId: query.sourceId } : {}) };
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
    return {
      items: page.map((row) => toDto(row, false)),
      nextCursor: rows.length > query.limit && last ? encodeCursor({ at: last.firstSeenAt, id: last.id }) : null,
      total,
    };
  }

  async get(id: string): Promise<ListingDto> {
    const row = await this.prisma.sourceListing.findUnique({ where: { id }, include: withSource });
    if (!row) throw notFound('Listing');
    return toDto(row, true);
  }

  /**
   * Makes a job from a listing, with its address, text and site, as report_job would. Safe to repeat: a listing
   * already reported returns its job. A dismissed listing can still be reported.
   */
  async report(id: string, body: ReportListingBody, caller: Caller): Promise<{ job: JobDto; created: boolean }> {
    const row = await this.prisma.sourceListing.findUnique({ where: { id } });
    if (!row) throw notFound('Listing');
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
        ...(body.extracted !== undefined ? { extracted: body.extracted } : {}),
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
