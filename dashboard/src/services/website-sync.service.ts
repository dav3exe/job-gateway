import { randomUUID } from 'node:crypto';
import { Prisma, type SavedGateway } from '@/generated/prisma/client';
import { ApiError } from '@/lib/api-error';
import { decodeCursor, pageOf } from '@/lib/cursor';
import type { Db, DbClient } from '@/lib/db';
import { SYNC_STEPS, syncActionSchema, type SyncChange, type SyncInstruction, type SyncJob, type SyncPull, type syncPushSchema, type SyncSite } from '@/shared/sync.schema';
import { ANSWERABLE_STATUSES } from '@/shared/website.schema';
import type { z } from 'zod';
import { isOpen } from './agent-key.service';
import { copyState, lockCopy } from './website-changes.service';
import { MAX_JOBS, stepsOf } from './website-jobs.service';
import { screenshotPaths } from './screenshots.service';
import { deleteBlobs } from '@/lib/blob-store';

/** Our side of a gateway's sync (docs/plans/mobile.md, M1-4). The gateway's word wins, except over a change still waiting for it. */

const EXPORT_PAGE = 50;
const REFUSED_DAYS = 30;
const iso = (date: Date | null) => date?.toISOString() ?? null;
const dateOf = (value: string | null) => (value === null ? null : new Date(value));
const jsonOrNull = (value: unknown) => (value === null ? Prisma.DbNull : (value as Prisma.InputJsonValue));

/** At most this much in one answer: Vercel stops at 4.5 MB. */
const PULL_ROWS = 500;
const PULL_CHARS = 2_000_000;

/** What was done here since, oldest first. */
export async function pullChanges(db: Db, gateway: SavedGateway, now = new Date()): Promise<SyncPull> {
  const { userId } = gateway;
  const [rows, sending] = await Promise.all([
    db.websiteChange.findMany({ where: { userId, refused: null }, orderBy: [{ at: 'asc' }, { id: 'asc' }], take: PULL_ROWS + 1 }),
    beingSent(db, userId, now),
  ]);
  const changes: SyncChange[] = [];
  let held = false;
  let chars = 0;
  for (const row of rows.slice(0, PULL_ROWS)) {
    const action = syncActionSchema.parse(row.action);
    if ('url' in action && sending.has(action.url)) {
      held = true;
      continue;
    }
    chars += JSON.stringify(action).length;
    if (changes.length > 0 && chars > PULL_CHARS) return { changes, firstSyncDone: gateway.syncedAt !== null, more: true, held };
    changes.push({ id: row.id, at: row.at.toISOString(), by: row.by as SyncChange['by'], action });
  }
  // With nothing to take in, asking again at once would get the same answer.
  return { changes, firstSyncDone: gateway.syncedAt !== null, more: rows.length > PULL_ROWS && changes.length > 0, held };
}

/**
 * Jobs with an approved draft while an agent's run here is open: it may be sending them this minute. Told of the
 * approval now, the gateway's agent would send them too, so the gateway hears of these once they are sent or the run is over.
 */
async function beingSent(db: Db, userId: string, now: Date): Promise<Set<string>> {
  const key = await db.agentKey.findUnique({ where: { userId } });
  if (!key || !isOpen(key, now)) return new Set();
  const jobs = await db.websiteJob.findMany({ where: { userId, draftStatus: 'approved' }, select: { url: true } });
  return new Set(jobs.map((job) => job.url));
}

const exportInclude = {
  source: { select: { url: true } },
  captures: true,
} satisfies Prisma.WebsiteJobInclude;

/** The first sync: everything here, for the gateway to merge by address. Each page and batch gives it ten more minutes. */
export async function exportPage(db: Db, gateway: SavedGateway, after?: string): Promise<{ sites: SyncSite[]; instructions: SyncInstruction[]; jobs: SyncJob[]; nextCursor: string | null }> {
  const { userId } = gateway;
  if (gateway.syncedAt) throw new ApiError(409, 'CONFLICT', 'The first sync is done already.');
  await db.savedGateway.update({ where: { id: gateway.id }, data: { syncStartedAt: new Date() } });
  const cursor = after ? decodeCursor(after) : null;
  const [sites, instructions, rows] = await Promise.all([
    after ? [] : db.websiteSource.findMany({ where: { userId } }),
    after ? [] : db.websiteInstruction.findMany({ where: { userId } }),
    db.websiteJob.findMany({
      where: { userId, ...(cursor ? { OR: [{ createdAt: { gt: cursor.at } }, { createdAt: cursor.at, id: { gt: cursor.id } }] } : {}) },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: EXPORT_PAGE + 1,
      include: exportInclude,
    }),
  ]);
  const { page, nextCursor } = pageOf(rows, EXPORT_PAGE, (row) => row.createdAt);
  const originals = await db.websiteJob.findMany({ where: { userId, id: { in: page.flatMap((job) => job.duplicateOfId ?? []) } }, select: { id: true, url: true } });
  const urlOf = new Map(originals.map((job) => [job.id, job.url]));
  return {
    sites: sites.map((site) => ({
      url: site.url,
      name: site.name,
      searchFor: site.searchFor,
      instructions: site.instructions,
      sendPolicy: site.sendPolicy as SyncSite['sendPolicy'],
      enabled: site.enabled,
      createdBy: site.createdBy as SyncSite['createdBy'],
      lastCheckedAt: iso(site.lastCheckedAt),
      lastCheckNote: site.lastCheckNote,
      sweepEveryHours: site.sweepEveryHours,
      sweepRequestedAt: iso(site.sweepRequestedAt),
      needsOwner: site.needsOwner,
      createdAt: site.createdAt.toISOString(),
      updatedAt: site.updatedAt.toISOString(),
    })),
    instructions: instructions.map((row) => ({
      target: row.target as SyncInstruction['target'],
      instructions: row.instructions,
      sendPolicy: row.sendPolicy as SyncInstruction['sendPolicy'],
      updatedAt: row.updatedAt.toISOString(),
    })),
    jobs: page.map((job) => ({
      url: job.url,
      siteUrl: job.source?.url ?? null,
      createdBy: job.createdBy as SyncJob['createdBy'],
      kind: job.kind as SyncJob['kind'],
      contact: job.contact,
      text: job.text,
      postedAt: iso(job.postedAt),
      status: job.status as SyncJob['status'],
      statusChangedAt: iso(job.statusChangedAt),
      outcome: job.outcome as SyncJob['outcome'],
      outcomeAt: iso(job.outcomeAt),
      history: stepsOf(job).slice(-SYNC_STEPS),
      note: job.note,
      extracted: job.extracted as SyncJob['extracted'],
      dedupeKey: job.dedupeKey,
      duplicateOfUrl: (job.duplicateOfId && urlOf.get(job.duplicateOfId)) || null,
      createdAt: job.createdAt.toISOString(),
      draft: job.draftStatus
        ? {
            channel: job.draftChannel as NonNullable<SyncJob['draft']>['channel'],
            to: job.draftTo,
            subject: job.draftSubject,
            text: job.draftText ?? '',
            status: job.draftStatus as NonNullable<SyncJob['draft']>['status'],
            note: job.draftNote,
            checks: (job.draftChecks ?? []) as NonNullable<SyncJob['draft']>['checks'],
            version: job.draftVersion,
            updatedAt: iso(job.draftUpdatedAt),
            approvedAt: iso(job.draftApprovedAt),
            sentAt: iso(job.draftSentAt),
          }
        : null,
      captures: job.captures.map((capture) => ({
        stage: capture.stage as SyncJob['captures'][number]['stage'],
        draftVersion: capture.draftVersion,
        pageUrl: capture.pageUrl,
        fields: capture.fields as SyncJob['captures'][number]['fields'],
      })),
    })),
    nextCursor,
  };
}

type Push = z.output<typeof syncPushSchema>;

/** The addresses and instruction levels with a change still waiting: the gateway's older word must not undo them. */
async function waitingFor(tx: DbClient, userId: string) {
  const rows = await tx.websiteChange.findMany({ where: { userId, refused: null }, select: { action: true } });
  const actions = rows.map((row) => syncActionSchema.parse(row.action));
  const urls = (prefix: string[]) => new Set(actions.flatMap((action) => ('url' in action && prefix.some((start) => action.kind.startsWith(start)) ? [action.url] : [])));
  return {
    jobs: urls(['job.', 'draft.']),
    sites: urls(['site.']),
    targets: new Set(actions.flatMap((action) => (action.kind === 'instructions' ? [action.target] : []))),
  };
}

async function saveBase(tx: DbClient, userId: string, base: NonNullable<Push['base']>, waiting: Awaited<ReturnType<typeof waitingFor>>): Promise<void> {
  await tx.websiteSource.deleteMany({ where: { userId, url: { notIn: [...base.sites.map((site) => site.url), ...waiting.sites] } } });
  const known = new Map((await tx.websiteSource.findMany({ where: { userId } })).map((site) => [site.url, site]));
  const added: Prisma.WebsiteSourceCreateManyInput[] = [];
  for (const site of base.sites) {
    if (waiting.sites.has(site.url)) continue;
    const data = {
      name: site.name,
      searchFor: site.searchFor,
      instructions: site.instructions,
      sendPolicy: site.sendPolicy,
      enabled: site.enabled,
      createdBy: site.createdBy,
      lastCheckedAt: dateOf(site.lastCheckedAt),
      lastCheckNote: site.lastCheckNote,
      sweepEveryHours: site.sweepEveryHours,
      sweepRequestedAt: dateOf(site.sweepRequestedAt),
      needsOwner: site.needsOwner,
    };
    const old = known.get(site.url);
    if (!old) added.push({ userId, url: site.url, createdAt: new Date(site.createdAt), ...data });
    // All sites come every time and few changed, so only those are written.
    else if (Object.entries(data).some(([key, value]) => JSON.stringify(old[key as keyof typeof data]) !== JSON.stringify(value))) await tx.websiteSource.update({ where: { id: old.id }, data });
  }
  if (added.length > 0) await tx.websiteSource.createMany({ data: added });
  for (const { target, instructions, sendPolicy } of base.instructions) {
    if (waiting.targets.has(target)) continue;
    await tx.websiteInstruction.upsert({ where: { userId_target: { userId, target } }, create: { userId, target, instructions, sendPolicy }, update: { instructions, sendPolicy } });
  }
}

/** Saves the gateway's jobs; returns the screenshots of the captures it replaced, to delete once this commits. */
async function saveJobs(tx: DbClient, userId: string, jobs: SyncJob[]): Promise<string[]> {
  const urls = jobs.flatMap((job) => [job.url, ...(job.duplicateOfUrl ? [job.duplicateOfUrl] : [])]);
  const [sites, known, total] = await Promise.all([
    tx.websiteSource.findMany({ where: { userId }, select: { id: true, url: true } }),
    tx.websiteJob.findMany({ where: { userId, url: { in: urls } }, select: { id: true, url: true } }),
    tx.websiteJob.count({ where: { userId } }),
  ]);
  const siteId = new Map(sites.map((site) => [site.url, site.id]));
  const jobId = new Map(known.map((job) => [job.url, job.id]));
  const added: Prisma.WebsiteJobCreateManyInput[] = [];
  const updated: string[] = [];
  const captures: Prisma.WebsiteCaptureCreateManyInput[] = [];
  for (const job of jobs) {
    const old = jobId.get(job.url);
    // Full. A gateway sends its newest MAX_JOBS only, so this is for years of use.
    if (!old && total + added.length >= MAX_JOBS) continue;
    const id = old ?? randomUUID();
    const data = {
      sourceId: (job.siteUrl && siteId.get(job.siteUrl)) ?? null,
      kind: job.kind,
      contact: job.contact,
      text: job.text,
      postedAt: dateOf(job.postedAt),
      status: job.status,
      statusChangedAt: dateOf(job.statusChangedAt),
      // A gateway that knows no outcomes leaves these out, and what is here stays.
      ...(job.outcome === undefined ? {} : { outcome: job.outcome, outcomeAt: dateOf(job.outcomeAt ?? null) }),
      ...(job.history ? { history: job.history } : {}),
      note: job.note,
      extracted: jsonOrNull(job.extracted),
      dedupeKey: job.dedupeKey,
      duplicateOfId: (job.duplicateOfUrl && jobId.get(job.duplicateOfUrl)) ?? null,
      draftChannel: job.draft?.channel ?? null,
      draftTo: job.draft?.to ?? null,
      draftSubject: job.draft?.subject ?? null,
      draftText: job.draft?.text ?? null,
      draftStatus: job.draft?.status ?? null,
      draftNote: job.draft?.note ?? null,
      draftChecks: jsonOrNull(job.draft?.checks ?? null),
      draftVersion: job.draft?.version ?? 0,
      draftUpdatedAt: dateOf(job.draft?.updatedAt ?? null),
      draftApprovedAt: dateOf(job.draft?.approvedAt ?? null),
      draftSentAt: dateOf(job.draft?.sentAt ?? null),
    };
    if (old) {
      await tx.websiteJob.update({ where: { id, userId }, data, select: { id: true } });
      updated.push(id);
    } else {
      added.push({ id, userId, url: job.url, createdBy: job.createdBy, createdAt: new Date(job.createdAt), ...data });
      jobId.set(job.url, id);
    }
    captures.push(...job.captures.map((capture) => ({ jobId: id, ...capture })));
  }
  if (added.length > 0) await tx.websiteJob.createMany({ data: added });
  // Screenshots an agent sent here while the gateway was away: the gateway's captures replace them.
  const replaced = updated.length > 0 ? await screenshotPaths(tx, { jobId: { in: updated } }) : [];
  if (updated.length > 0) await tx.websiteCapture.deleteMany({ where: { jobId: { in: updated } } });
  if (captures.length > 0) await tx.websiteCapture.createMany({ data: captures });
  return replaced;
}

/** How an app from before a kind of change refuses it (the gateway's website-sync.service.ts; installed copies keep these words). */
const APP_TOO_OLD = 'Your Job Gateway app does not know this change yet. Update the app on your computer.';

/**
 * Answers about applications that only this copy has. An app from before answers refused them, so once it is updated
 * it sends those jobs with none, which must not read as the owner taking the answer back: that would have left a step
 * in its history. Each is noted for the gateway to record, which also keeps this batch from touching the job. One the
 * gateway refused for a real reason is left to its word. Returns how many.
 */
async function keepAnswers(tx: DbClient, userId: string, jobs: SyncJob[], waiting: Set<string>): Promise<number> {
  const unanswered = jobs.filter(
    ({ url, status, outcome, history }) =>
      outcome === null && history !== undefined && history.length < SYNC_STEPS && ANSWERABLE_STATUSES.includes(status) && !waiting.has(url) && !history.some((step) => step.type === 'outcome'),
  );
  if (unanswered.length === 0) return 0;
  const answered = await tx.websiteJob.findMany({ where: { userId, url: { in: unanswered.map((job) => job.url) }, outcome: { not: null } }, select: { url: true, outcome: true, outcomeAt: true } });
  if (answered.length === 0) return 0;
  const refusals = (await tx.websiteChange.findMany({ where: { userId, refused: { not: null } } })).flatMap((row) => {
    const { data } = syncActionSchema.safeParse(row.action);
    return data?.kind === 'job.outcome' ? [{ id: row.id, by: row.by, url: data.url, tooOld: row.refused === APP_TOO_OLD }] : [];
  });
  let kept = 0;
  for (const { url, outcome, outcomeAt } of answered) {
    const refused = refusals.filter((row) => row.url === url);
    if (refused.some((row) => !row.tooOld)) continue;
    const action = syncActionSchema.parse({ kind: 'job.outcome', url, body: { outcome, ...(outcomeAt ? { at: outcomeAt.toISOString() } : {}) } });
    // It waits again, so what the owner was told about it is no longer so.
    await tx.websiteChange.deleteMany({ where: { userId, id: { in: refused.map((row) => row.id) } } });
    await tx.websiteChange.create({ data: { userId, by: refused[0]?.by ?? 'owner', action: action as Prisma.InputJsonValue } });
    waiting.add(url);
    kept += 1;
  }
  return kept;
}

/** One batch from the gateway, all or nothing. Sending the same batch twice gives the same copy. `kept`: answers it did not know, now waiting for it. */
export async function applyPush(db: Db, gateway: SavedGateway, push: Push, now = new Date()): Promise<{ sites: number; jobs: number; syncedAt: string | null; kept: number }> {
  const { userId } = gateway;
  const forget: string[] = [];
  const result = await db.$transaction(
    async (tx) => {
      await lockCopy(tx, userId);
      const copy = await copyState(tx, userId, now);
      if (copy.gateway?.id !== gateway.id) throw new ApiError(409, 'FIRST_SYNC_RESTART', 'The first sync took too long. Start it again.');

      await tx.websiteChange.deleteMany({
        where: { userId, OR: [{ id: { in: push.handled.filter((item) => item.refused === null).map((item) => item.id) } }, { refused: { not: null }, at: { lt: new Date(now.getTime() - REFUSED_DAYS * 86_400_000) } }] },
      });
      for (const { id, refused } of push.handled) if (refused !== null) await tx.websiteChange.updateMany({ where: { id, userId }, data: { refused } });

      const waiting = await waitingFor(tx, userId);
      if (push.base) await saveBase(tx, userId, push.base, waiting);
      const kept = await keepAnswers(tx, userId, push.jobs, waiting.jobs);
      const jobs = push.jobs.filter((job) => !waiting.jobs.has(job.url));
      if (jobs.length > 0) forget.push(...(await saveJobs(tx, userId, jobs)));

      const { syncedAt } = await tx.savedGateway.update({ where: { id: gateway.id }, data: { lastSeenAt: now, ...(gateway.syncedAt ? {} : { syncStartedAt: now }), ...(push.last ? { syncedAt: now } : {}) }, select: { syncedAt: true } });
      const [sites, jobCount] = await Promise.all([tx.websiteSource.count({ where: { userId } }), tx.websiteJob.count({ where: { userId } })]);
      return { sites, jobs: jobCount, syncedAt: iso(syncedAt), kept };
    },
    { timeout: 25_000, maxWait: 10_000 },
  );
  await deleteBlobs(forget);
  return result;
}
