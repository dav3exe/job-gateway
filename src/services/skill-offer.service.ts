import { randomUUID } from 'node:crypto';
import { AppError, notFound } from '../lib/errors.js';
import type { GatewayEvents } from '../lib/events.js';
import type { PrismaClient } from '../lib/prisma.js';
import { skillHash, type SkillFile } from '../lib/skill-hash.js';
import type { SkillOfferBody, SkillReportBody } from '../schemas/skill.schema.js';

export type SkillAction = 'install' | 'remove';
export type SkillOfferStatus = 'offered' | 'installed' | 'removed' | 'declined' | 'failed';

/** Where one skill stands for this owner's agent: the dashboard's Agent page shows it. No files. */
export interface SkillStateDto {
  slug: string;
  offerId: string;
  /** install | remove: what the owner asked for last. */
  action: SkillAction;
  /** offered: waiting for the agent. Then installed, removed, declined (the owner said no) or failed. */
  status: SkillOfferStatus;
  version: number;
  /** The version the agent has now, or null. Saying no to a newer one, or to a removal, leaves it as it was. */
  installedVersion: number | null;
  name: string;
  /** The agent's note with its report, or null. */
  note: string | null;
  offeredAt: string;
  reportedAt: string | null;
}

/** An offer waiting for the agent: everything it needs to explain the skill, ask, and set it up or remove it. */
export interface SkillOfferDto extends SkillStateDto {
  whatItDoes: string;
  files: SkillFile[];
  contentHash: string;
}

type Row = Awaited<ReturnType<PrismaClient['skillOffer']['findUniqueOrThrow']>>;

const filesOf = (row: Row): SkillFile[] => row.files as unknown as SkillFile[];

function stateOf(row: Row): SkillStateDto {
  return {
    slug: row.slug,
    offerId: row.offerId,
    action: row.action as SkillAction,
    status: row.status as SkillOfferStatus,
    version: row.version,
    installedVersion: row.installedVersion,
    name: row.name,
    note: row.note,
    offeredAt: row.offeredAt.toISOString(),
    reportedAt: row.reportedAt?.toISOString() ?? null,
  };
}

/** Which reports answer which kind of offer. declined and failed answer both. */
const ANSWERS: Record<SkillAction, SkillReportBody['status'][]> = {
  install: ['installed', 'declined', 'failed'],
  remove: ['removed', 'declined', 'failed'],
};

/**
 * Skills the owner offered to their agent (milestone S2). The owner offers and asks for removals on the dashboard;
 * the agent lists what waits, asks the owner, and reports. Nothing here installs anything: the agent does that on
 * its own side, only after the owner said yes.
 */
export class SkillOfferService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly events: GatewayEvents,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Every skill offered so far, by name, for the Agent page. */
  async list(): Promise<SkillStateDto[]> {
    const rows = await this.prisma.skillOffer.findMany({ orderBy: { name: 'asc' } });
    return rows.map(stateOf);
  }

  /** The offers still waiting for the agent, oldest first, with the files. */
  async waiting(): Promise<SkillOfferDto[]> {
    const rows = await this.prisma.skillOffer.findMany({ where: { status: 'offered' }, orderBy: { offeredAt: 'asc' } });
    return rows.map((row) => ({ ...stateOf(row), whatItDoes: row.whatItDoes, files: filesOf(row), contentHash: row.contentHash }));
  }

  /**
   * The owner offers a skill. The files must match contentHash, or nothing is stored: the agent must only ever see
   * the copy our team checked. A new offer replaces whatever was there for that skill (a newer version, or asking
   * again after a no).
   */
  async offer(body: SkillOfferBody): Promise<SkillStateDto> {
    if (skillHash(body.files) !== body.contentHash) {
      throw new AppError(400, 'VALIDATION_ERROR', 'The files do not match contentHash, so the skill was not offered. Reload the page and try again.');
    }
    const fields = {
      offerId: randomUUID(),
      action: 'install',
      status: 'offered',
      version: body.version,
      name: body.name,
      whatItDoes: body.whatItDoes,
      files: body.files.map(({ path, text }) => ({ path, text })),
      contentHash: body.contentHash,
      note: null,
      offeredAt: this.now(),
      reportedAt: null,
    };
    const row = await this.prisma.skillOffer.upsert({ where: { slug: body.slug }, create: { slug: body.slug, ...fields }, update: fields });
    this.events.emit('skill.offered', { offerId: row.offerId, slug: row.slug, action: 'install' });
    return stateOf(row);
  }

  /**
   * The owner asks for an installed skill to be removed. The agent asks them again before deleting anything.
   * Allowed while the agent has the skill and nothing is waiting for an answer.
   */
  async requestRemoval(slug: string): Promise<SkillStateDto> {
    const row = await this.prisma.skillOffer.findUnique({ where: { slug } });
    if (!row) throw notFound('Skill');
    if (row.status === 'offered') throw new AppError(409, 'CONFLICT', 'Your agent has not answered the last request for that skill yet.');
    if (row.installedVersion === null) throw new AppError(409, 'CONFLICT', 'That skill is not added to your agent, so there is nothing to remove.');
    const updated = await this.prisma.skillOffer.update({
      where: { slug },
      data: { offerId: randomUUID(), action: 'remove', status: 'offered', note: null, offeredAt: this.now(), reportedAt: null },
    });
    this.events.emit('skill.offered', { offerId: updated.offerId, slug, action: 'remove' });
    return stateOf(updated);
  }

  /** The agent says what happened. Only the latest request can be answered, and only once. */
  async report(offerId: string, body: SkillReportBody): Promise<SkillStateDto> {
    const row = await this.prisma.skillOffer.findUnique({ where: { offerId } });
    if (!row) throw new AppError(404, 'NOT_FOUND', 'No such offer. The owner may have offered the skill again: call get_skill_offers for the current one.');
    if (row.status !== 'offered') throw new AppError(409, 'CONFLICT', `That offer was already answered (${row.status}).`);
    const action = row.action as SkillAction;
    if (!ANSWERS[action].includes(body.status)) {
      throw new AppError(400, 'VALIDATION_ERROR', `A ${action === 'install' ? 'skill to add' : 'removal'} is answered with ${ANSWERS[action].join(', ')}.`);
    }
    const updated = await this.prisma.skillOffer.update({
      where: { offerId },
      data: {
        status: body.status,
        ...(body.status === 'installed' ? { installedVersion: row.version } : body.status === 'removed' ? { installedVersion: null } : {}),
        note: body.note && body.note.length > 0 ? body.note : null,
        reportedAt: this.now(),
      },
    });
    this.events.emit('skill.reported', { offerId, slug: updated.slug, status: body.status });
    return stateOf(updated);
  }
}
