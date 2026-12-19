import type { Logger } from 'pino';
import { notFound, safeReason } from '../lib/errors.js';
import type { GatewayEvents } from '../lib/events.js';
import type { PrismaClient } from '../lib/prisma.js';
import { websiteNoticesSchema } from '../schemas/notice.schema.js';

const FETCH_TIMEOUT_MS = 15_000;
/** 20 notices at their longest are well under this. */
const MAX_BYTES = 256 * 1024;

export interface NoticeDto {
  id: string;
  title: string;
  body: string;
  postedAt: string;
  expiresAt: string | null;
  /** When the agent said it had read it, or null. */
  readAt: string | null;
}

type Row = Awaited<ReturnType<PrismaClient['notice']['findUniqueOrThrow']>>;

const toDto = (row: Row): NoticeDto => ({
  id: row.id,
  title: row.title,
  body: row.body,
  postedAt: row.postedAt.toISOString(),
  expiresAt: row.expiresAt?.toISOString() ?? null,
  readAt: row.readAt?.toISOString() ?? null,
});

/**
 * Notices from the Job Gateway team (milestone A2). The gateway asks the website for the live ones, keeps each once and
 * tells the agent of new ones. It sends nothing about its owner: the address is the same for every gateway.
 */
export class NoticeService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly events: GatewayEvents,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** The live notices, newest first; unread leaves out what the agent has read. */
  async list({ unread = false }: { unread?: boolean } = {}): Promise<NoticeDto[]> {
    const rows = await this.prisma.notice.findMany({
      // The end date is checked here too: the website's answer can be half an hour old, or this computer offline.
      where: { withdrawnAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: this.now() } }], ...(unread ? { readAt: null } : {}) },
      orderBy: [{ postedAt: 'desc' }, { id: 'desc' }],
    });
    return rows.map(toDto);
  }

  /** The agent has read it. Saying so again changes nothing. */
  async markRead(id: string): Promise<NoticeDto> {
    const row = await this.prisma.notice.findUnique({ where: { id } });
    if (!row) throw notFound('Notice');
    if (row.readAt) return toDto(row);
    const updated = await this.prisma.notice.update({ where: { id }, data: { readAt: this.now() } });
    this.events.emit('notice.read', { noticeId: id });
    return toDto(updated);
  }

  /**
   * Reads the website's live notices. New ones are kept and announced; ones it no longer lists were withdrawn. While it
   * cannot be reached, or answers something else, the notices here stay as they are.
   */
  async refresh(websiteUrl: string, logger: Logger, fetcher: typeof fetch = fetch): Promise<void> {
    let listed;
    try {
      listed = websiteNoticesSchema.parse(await read(`${websiteUrl}/api/notices`, fetcher)).data;
    } catch (error) {
      logger.warn({ reason: safeReason(error) }, 'The notices could not be read; trying again in half an hour');
      return;
    }
    const live = listed.map((notice) => notice.id);
    const known = new Set((await this.prisma.notice.findMany({ where: { id: { in: live } }, select: { id: true } })).map((row) => row.id));
    const fresh = listed.filter((notice) => !known.has(notice.id) && (notice.expiresAt === null || new Date(notice.expiresAt) > this.now()));
    await this.prisma.$transaction([
      this.prisma.notice.updateMany({ where: { id: { notIn: live }, withdrawnAt: null }, data: { withdrawnAt: this.now() } }),
      // Listed again: an older copy of the answer had left it out.
      this.prisma.notice.updateMany({ where: { id: { in: live }, withdrawnAt: { not: null } }, data: { withdrawnAt: null } }),
      ...fresh.map(({ id, title, body, postedAt, expiresAt }) =>
        this.prisma.notice.create({ data: { id, title, body, postedAt: new Date(postedAt), expiresAt: expiresAt ? new Date(expiresAt) : null } }),
      ),
    ]);
    for (const notice of fresh) this.events.emit('notice.posted', { noticeId: notice.id });
  }
}

/** The answer as JSON, read only up to MAX_BYTES. A redirect is an error: the address is the website's own. */
async function read(url: string, fetcher: typeof fetch): Promise<unknown> {
  const response = await fetcher(url, { redirect: 'error', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!response.ok || !response.body) throw new Error(`the website answered ${String(response.status)}.`);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > MAX_BYTES) throw new Error('the answer was too long.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
}
