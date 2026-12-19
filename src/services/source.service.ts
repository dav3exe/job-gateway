import { decodeCursor, encodeCursor } from '../lib/cursor.js';
import { AppError, notFound } from '../lib/errors.js';
import type { GatewayEvents } from '../lib/events.js';
import { isUniqueViolation, type PrismaClient } from '../lib/prisma.js';
import { sweepInfo, type SweepInfo, type SweepState } from '../lib/sweep.js';
import { collectedByGateway, handedBack } from './collect.service.js';
import type { Caller } from '../middleware/api-key.js';
import {
  createSource,
  deleteSource,
  findSourceById,
  findSourcesPage,
  updateSource,
  type SourceWithCount,
} from '../models/source.model.js';
import type { CreateSourceBody, GatewayUpdateSourceBody, ListSourcesQuery } from '../schemas/api.schema.js';

export interface SourceDto {
  id: string;
  /** website */
  kind: string;
  name: string;
  url: string;
  /** What to look for there, in the owner's words. */
  searchFor: string | null;
  /** How the agent should treat this site, in the owner's words. */
  instructions: string | null;
  /** draft | send, or null to follow the Websites platform setting and then the general one. */
  sendPolicy: string | null;
  /** Agents skip disabled sources. */
  enabled: boolean;
  /** owner | agent */
  createdBy: string;
  lastCheckedAt: string | null;
  lastCheckNote: string | null;
  /** How the agent searched it last time (search address, filters, pages), from report_source_check: start there. */
  route: string | null;
  /** How often it should be swept, when next, and how it stands (scheduled, due, overdue, never, needs_you, paused). */
  sweep: SweepInfo;
  /**
   * Who sweeps it this round: "gateway" for a site whose jobs feed the gateway reads itself (W1; its new listings
   * come through list_new_listings), else "agent". A failed read gives the round to the agent, with collectNote.
   */
  sweptBy: 'gateway' | 'agent';
  /** What the gateway's last read of the feed found, or why it failed; null for sites it does not read. */
  collectNote: string | null;
  collectedAt: string | null;
  /** The owner's choice (W1-4): false is "Your agent only", where the gateway never opens the site or helps with it. */
  gatewayHelp: boolean;
  /** The gateway would read this site, but its read failed this round, so the agent sweeps it (collectNote says why). */
  handedBack: boolean;
  /** From the agent's last check: jobs reported since the check before it, and listings passed over (null: not said). */
  lastReportedCount: number | null;
  lastPassedOverCount: number | null;
  /** Jobs reported from this source. */
  jobCount: number;
  /** Listings the gateway has read from the site's feed and still holds (W1); 0 for sites it does not read. A listing becomes a job only when the agent reports it. */
  listingCount: number;
  /** Whether GET /api/sources/:id/logo has the site's logo; else show the globe icon. */
  hasLogo: boolean;
  /** When that logo last changed, to avoid a stale cached copy. */
  logoUpdatedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

function toSourceDto(source: SourceWithCount): SourceDto {
  return {
    id: source.id,
    kind: source.kind,
    name: source.name,
    url: source.url,
    searchFor: source.searchFor,
    instructions: source.instructions,
    sendPolicy: source.sendPolicy,
    enabled: source.enabled,
    createdBy: source.createdBy,
    lastCheckedAt: source.lastCheckedAt?.toISOString() ?? null,
    lastCheckNote: source.lastCheckNote,
    route: source.sweepRoute,
    sweep: sweepInfo(source),
    sweptBy: collectedByGateway(source) ? 'gateway' : 'agent',
    collectNote: source.collectNote,
    collectedAt: source.collectedAt?.toISOString() ?? null,
    gatewayHelp: source.gatewayHelp,
    handedBack: handedBack(source),
    lastReportedCount: source.lastReportedCount,
    lastPassedOverCount: source.lastPassedOverCount,
    jobCount: source._count.jobs,
    listingCount: source._count.listings,
    hasLogo: source.logoPath !== null,
    logoUpdatedAt: source.logoUpdatedAt?.toISOString() ?? null,
    createdAt: source.createdAt.toISOString(),
    updatedAt: source.updatedAt.toISOString(),
  };
}

/** Websites agents search for jobs. Chat sources are the monitored chats (see ChatService). */
export class SourceService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly events?: GatewayEvents,
  ) {}

  /** Every source with its sweep state, for the scheduler and the dashboard's summary. */
  async sweepStates(): Promise<SourceDto[]> {
    const rows = await this.prisma.source.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { jobs: true, listings: true } } } });
    return rows.map(toSourceDto);
  }

  /** Counts per sweep state, for the dashboard (nav badge, Sources and Gateway pages). */
  async sweepSummary(): Promise<{ total: number; watched: number; attention: number } & Record<SweepState, number>> {
    const counts: Record<SweepState, number> = { paused: 0, needs_you: 0, never: 0, due: 0, overdue: 0, scheduled: 0 };
    const all = await this.sweepStates();
    for (const source of all) counts[source.sweep.state] += 1;
    return { total: all.length, watched: all.length - counts.paused, attention: counts.overdue + counts.never + counts.needs_you, ...counts };
  }

  /** The owner pressed Sweep now: the site is due at once and the watcher wakes the agent. */
  async requestSweep(id: string): Promise<SourceDto> {
    if (!(await findSourceById(this.prisma, id))) throw notFound('Source');
    const source = toSourceDto(await updateSource(this.prisma, id, { sweepRequestedAt: new Date(), enabled: true }));
    this.announce(source);
    return source;
  }

  announce(source: SourceDto): void {
    this.events?.emit('source.due', {
      sourceId: source.id,
      name: source.name,
      state: source.sweep.state,
      everyHours: source.sweep.everyHours,
      lastCheckedAt: source.lastCheckedAt,
      // Why the gateway handed this round back, when its read of the site's feed failed.
      reason: source.handedBack ? source.collectNote : null,
      route: source.route,
      gatewayHelp: source.gatewayHelp,
    });
  }

  async list(query: ListSourcesQuery): Promise<{ items: SourceDto[]; nextCursor: string | null }> {
    const cursor = query.cursor ? decodeCursor(query.cursor) : undefined;
    const rows = await findSourcesPage(this.prisma, query, cursor, query.limit);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: page.map(toSourceDto),
      nextCursor: rows.length > query.limit && last ? encodeCursor({ at: last.createdAt, id: last.id }) : null,
    };
  }

  async get(id: string): Promise<SourceDto> {
    const source = await findSourceById(this.prisma, id);
    if (!source) throw notFound('Source');
    return toSourceDto(source);
  }

  async create(body: CreateSourceBody, caller: Caller): Promise<SourceDto> {
    try {
      const source = await createSource(this.prisma, {
        url: body.url,
        name: body.name ?? new URL(body.url).hostname,
        searchFor: body.searchFor || null,
        createdBy: caller,
      });
      return toSourceDto(source);
    } catch (error) {
      if (isUniqueViolation(error)) throw new AppError(409, 'CONFLICT', 'That site is already a source.');
      throw error;
    }
  }

  async update(id: string, body: GatewayUpdateSourceBody): Promise<SourceDto> {
    if (!(await findSourceById(this.prisma, id))) throw notFound('Source');
    const source = await updateSource(this.prisma, id, {
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.searchFor !== undefined ? { searchFor: body.searchFor || null } : {}),
      ...(body.enabled !== undefined ? { enabled: body.enabled } : {}),
      ...(body.instructions !== undefined ? { instructions: body.instructions } : {}),
      ...(body.sendPolicy !== undefined ? { sendPolicy: body.sendPolicy } : {}),
      ...(body.sweepEveryHours !== undefined ? { sweepEveryHours: body.sweepEveryHours } : {}),
      ...(body.gatewayHelp !== undefined ? { gatewayHelp: body.gatewayHelp } : {}),
    });
    return toSourceDto(source);
  }

  /** Whether the owner lets the gateway help with this site (false: "Your agent only"). 404 for an unknown one. */
  async gatewayHelps(id: string): Promise<boolean> {
    const source = await findSourceById(this.prisma, id);
    if (!source) throw notFound('Source');
    return source.gatewayHelp;
  }

  /**
   * An agent searched this source: when, and what it found or why it could not. route: undefined keeps the saved
   * one, null or "" clears it. passedOver: how many listings it passed over, when it said. The jobs it reported are
   * counted from the jobs saved for this source since its last check (or within one interval, the first time).
   */
  async recordCheck(id: string, note: string, needsOwner = false, at = new Date(), route?: string | null, passedOver?: number): Promise<SourceDto> {
    const before = await findSourceById(this.prisma, id);
    if (!before) throw notFound('Source');
    const since = before.lastCheckedAt ?? new Date(at.getTime() - before.sweepEveryHours * 3_600_000);
    const reported = await this.prisma.jobPost.count({ where: { sourceId: id, createdAt: { gt: since, lte: at } } });
    return toSourceDto(
      await updateSource(this.prisma, id, {
        lastCheckedAt: at,
        lastCheckNote: note,
        needsOwner,
        sweepRequestedAt: null,
        lastReportedCount: reported,
        lastPassedOverCount: passedOver ?? null,
        ...(route !== undefined ? { sweepRoute: route?.trim() || null } : {}),
      }),
    );
  }

  async remove(id: string): Promise<void> {
    if (!(await findSourceById(this.prisma, id))) throw notFound('Source');
    await deleteSource(this.prisma, id);
  }
}
