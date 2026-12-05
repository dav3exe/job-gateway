import { decodeCursor, encodeCursor } from '../lib/cursor.js';
import { AppError, notFound } from '../lib/errors.js';
import { isUniqueViolation, type PrismaClient } from '../lib/prisma.js';
import type { Caller } from '../middleware/api-key.js';
import {
  createSource,
  deleteSource,
  findSourceById,
  findSourcesPage,
  updateSource,
  type SourceWithCount,
} from '../models/source.model.js';
import type { CreateSourceBody, ListSourcesQuery, UpdateSourceBody } from '../schemas/api.schema.js';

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
  /** Jobs reported from this source. */
  jobCount: number;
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
    jobCount: source._count.jobs,
    createdAt: source.createdAt.toISOString(),
    updatedAt: source.updatedAt.toISOString(),
  };
}

/** Websites agents search for jobs. Chat sources are the monitored chats (see ChatService). */
export class SourceService {
  constructor(private readonly prisma: PrismaClient) {}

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

  async update(id: string, body: UpdateSourceBody): Promise<SourceDto> {
    if (!(await findSourceById(this.prisma, id))) throw notFound('Source');
    const source = await updateSource(this.prisma, id, {
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.searchFor !== undefined ? { searchFor: body.searchFor || null } : {}),
      ...(body.enabled !== undefined ? { enabled: body.enabled } : {}),
      ...(body.instructions !== undefined ? { instructions: body.instructions } : {}),
      ...(body.sendPolicy !== undefined ? { sendPolicy: body.sendPolicy } : {}),
    });
    return toSourceDto(source);
  }

  /** An agent searched this source: when, and what it found or why it could not. */
  async recordCheck(id: string, note: string): Promise<SourceDto> {
    if (!(await findSourceById(this.prisma, id))) throw notFound('Source');
    return toSourceDto(await updateSource(this.prisma, id, { lastCheckedAt: new Date(), lastCheckNote: note }));
  }

  async remove(id: string): Promise<void> {
    if (!(await findSourceById(this.prisma, id))) throw notFound('Source');
    await deleteSource(this.prisma, id);
  }
}
