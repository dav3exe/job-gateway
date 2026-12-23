import type { Prisma } from '../generated/prisma/client.js';
import type { PrismaClient } from '../lib/prisma.js';
import { changeJob, createJob } from '../models/job.model.js';
import { upsertPlatformInstructions } from '../models/platform-setting.model.js';
import type { SyncExport, SyncInstruction, SyncJob, SyncSite } from '../schemas/sync.schema.js';

const dateOf = (value: string | null) => (value === null ? null : new Date(value));
const isLater = (theirs: string | null, ours: Date | null | undefined) => theirs !== null && (!ours || new Date(theirs) > ours);

/**
 * The first sync's other half: what the owner's website account already held, from before this gateway, is put
 * together with what is here. Records with the same address become one. Doing it twice changes nothing more.
 */
export class WebsiteMerge {
  constructor(private readonly prisma: PrismaClient) {}

  async all(pageAfter: (cursor: string | null) => Promise<SyncExport>): Promise<void> {
    /** Reposts are joined to their originals once all are here. */
    const reposts: { url: string; of: string }[] = [];
    let cursor: string | null = null;
    do {
      const page: SyncExport = await pageAfter(cursor);
      for (const site of page.sites) await this.site(site);
      for (const row of page.instructions) await this.instructions(row);
      for (const job of page.jobs) {
        await this.job(job);
        if (job.duplicateOfUrl) reposts.push({ url: job.url, of: job.duplicateOfUrl });
      }
      cursor = page.nextCursor;
    } while (cursor);
    for (const { url, of } of reposts) {
      const original = await this.prisma.jobPost.findFirst({ where: { url: of, origin: 'website' }, select: { id: true } });
      if (!original) continue;
      await this.prisma.jobPost.updateMany({ where: { url, origin: 'website', status: 'duplicate', duplicateOfId: null }, data: { duplicateOfId: original.id } });
    }
  }

  private async site(site: SyncSite): Promise<void> {
    const local = await this.prisma.source.findUnique({ where: { url: site.url } });
    const checked = { lastCheckedAt: dateOf(site.lastCheckedAt), lastCheckNote: site.lastCheckNote, needsOwner: site.needsOwner };
    if (!local) {
      const { url, name, searchFor, instructions, sendPolicy, enabled, createdBy, sweepEveryHours } = site;
      await this.prisma.source.create({
        data: { url, name, searchFor, instructions, sendPolicy, enabled, createdBy, sweepEveryHours, ...checked, sweepRequestedAt: dateOf(site.sweepRequestedAt), createdAt: new Date(site.createdAt) },
      });
      return;
    }
    const theirs = isLater(site.updatedAt, local.updatedAt);
    await this.prisma.source.update({
      where: { id: local.id },
      data: {
        searchFor: later(theirs, site.searchFor, local.searchFor),
        instructions: later(theirs, site.instructions, local.instructions),
        sendPolicy: later(theirs, site.sendPolicy, local.sendPolicy),
        ...(theirs ? { name: site.name, enabled: site.enabled } : {}),
        ...(isLater(site.lastCheckedAt, local.lastCheckedAt) ? checked : {}),
      },
    });
  }

  /** General "send" also covers chats and email, which only someone at this computer may allow. */
  private async instructions(row: SyncInstruction): Promise<void> {
    const local = await this.prisma.platformSetting.findUnique({ where: { platform: row.target } });
    const theirs = isLater(row.updatedAt, local?.updatedAt);
    await upsertPlatformInstructions(this.prisma, row.target, {
      instructions: later(theirs, row.instructions, local?.instructions ?? null),
      sendPolicy: later(theirs, row.target === 'general' && row.sendPolicy === 'send' ? null : row.sendPolicy, local?.sendPolicy ?? null),
    });
  }

  private async job(job: SyncJob): Promise<void> {
    const local = await this.prisma.jobPost.findUnique({ where: { url: job.url } });
    // This computer knows the address from a chat or an email: that job stays as it is, and private.
    if (local && local.origin !== 'website') return;
    if (!local) {
      const site = job.siteUrl ? await this.prisma.source.findUnique({ where: { url: job.siteUrl }, select: { id: true } }) : null;
      await createJob(
        this.prisma,
        {
          origin: 'website',
          url: job.url,
          sourceId: site?.id ?? null,
          createdBy: job.createdBy,
          kind: job.kind,
          contact: job.contact,
          text: job.text,
          postedAt: dateOf(job.postedAt),
          status: job.status,
          statusChangedAt: dateOf(job.statusChangedAt),
          outcome: job.outcome ?? null,
          outcomeAt: dateOf(job.outcomeAt ?? null),
          note: job.note,
          ...(job.extracted ? { extracted: job.extracted as Prisma.InputJsonObject } : {}),
          dedupeKey: job.dedupeKey,
          createdAt: new Date(job.createdAt),
          ...draftOf(job),
        },
        { backfilled: true, steps: job.history },
      );
      return;
    }
    // Only the latest decision and answer are taken over: this computer has its own steps before them.
    const decided = isLater(job.statusChangedAt, local.statusChangedAt) ? dateOf(job.statusChangedAt) : null;
    const whoDecided = job.history?.findLast((step) => step.type === 'status' && step.to === job.status)?.by ?? null;
    await changeJob(
      this.prisma,
      local.id,
      { status: decided ? job.status : undefined, at: decided ?? new Date(), by: whoDecided, backfilled: whoDecided === null },
      {
        ...(decided ? { statusChangedAt: decided } : {}),
        note: local.note ?? job.note,
        contact: local.contact ?? job.contact,
        // A draft here wins: it is the one the agent on this computer works with.
        ...(local.draftStatus === null ? draftOf(job) : {}),
      },
    );
    const heard = dateOf(job.outcomeAt ?? null);
    if (job.outcome && heard && isLater(job.outcomeAt ?? null, local.outcomeAt)) {
      const by = job.history?.findLast((step) => step.type === 'outcome' && step.to === job.outcome)?.by ?? null;
      await changeJob(this.prisma, local.id, { outcome: job.outcome, at: heard, by, backfilled: by === null });
    }
  }
}

function draftOf({ draft, captures }: SyncJob) {
  if (!draft) return {};
  return {
    draftChannel: draft.channel,
    draftTo: draft.to,
    draftSubject: draft.subject,
    draftText: draft.text,
    draftStatus: draft.status,
    draftNote: draft.note,
    draftChecks: draft.checks as Prisma.InputJsonArray,
    draftVersion: draft.version,
    draftUpdatedAt: dateOf(draft.updatedAt),
    draftApprovedAt: dateOf(draft.approvedAt),
    draftSentAt: dateOf(draft.sentAt),
    captures: { create: captures },
  };
}

/** The later side's value, but an empty one never clears what the other side has. */
const later = (theirs: boolean, them: string | null, us: string | null) => (theirs ? (them ?? us) : (us ?? them));
