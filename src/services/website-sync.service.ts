import type { Logger } from 'pino';
import { z } from 'zod';
import type { Prisma } from '../generated/prisma/client.js';
import { decrypt, encrypt } from '../lib/crypto.js';
import { AppError, safeReason } from '../lib/errors.js';
import type { PrismaClient } from '../lib/prisma.js';
import { draftOpenWhere } from '../models/job.model.js';
import { gatewayId } from '../models/gateway-identity.model.js';
import {
  SYNC_BATCH,
  SYNC_BATCH_CHARS,
  SYNC_STEPS,
  SYNC_TARGETS,
  syncActionSchema,
  syncExportSchema,
  syncInstructionSchema,
  syncJobSchema,
  syncPullSchema,
  syncPushedSchema,
  syncSiteSchema,
  type SyncAction,
  type SyncInstruction,
  type SyncJob,
  type SyncPull,
  type SyncPush,
  type SyncSite,
} from '../schemas/sync.schema.js';
import type { CaptureService } from './capture.service.js';
import type { DraftService } from './draft.service.js';
import type { InstructionsService } from './instructions.service.js';
import type { JobQueryService } from './job-query.service.js';
import type { SourceService } from './source.service.js';
import { WebsiteMerge } from './website-merge.service.js';

/** off: the owner keeps no copy. removed: the website said the owner stopped it there. */
export interface WebsiteSyncDto {
  /** False when the gateway runs from its code without ACCOUNT_LINK_URL. */
  available: boolean;
  state: 'off' | 'removed' | 'starting' | 'on';
  /** When the copy was last brought up to date. */
  syncedAt: string | null;
  /** Why the last try failed, or null. It tries again by itself. */
  problem: string | null;
}

export const NO_SYNC: WebsiteSyncDto = { available: false, state: 'off', syncedAt: null, problem: null };

export interface WebsiteSyncOptions {
  /** The website's origin. */
  websiteUrl: string;
  encryptionKey: Buffer;
  fetch?: typeof fetch;
  now?: () => number;
}

interface Services {
  jobs: JobQueryService;
  drafts: DraftService;
  captures: Pick<CaptureService, 'attach'>;
  sources: SourceService;
  instructions: InstructionsService;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** Twice a day, and up to this much later, so gateways do not all wake the website's database at once. */
const EVERY = 12 * HOUR;
const SPREAD = HOUR;
/** How often to ask whether something waits: often while a draft waits for the owner, else now and then. */
const ASK_WAITING = 3 * MINUTE;
const ASK_IDLE = HOUR;
/** An agent often saves several drafts in a row: they go together once it has been quiet, or after the longest wait. */
const QUIET = 2 * MINUTE;
const LONGEST_WAIT = 10 * MINUTE;
/** Each sync wakes the website's database, so drafts saved one after another do not each start one. */
const DRAFT_GAP = 5 * MINUTE;
const REQUEST_TIMEOUT = 45_000;
/** The website keeps at most this many jobs an account. */
const MAX_JOBS = 5_000;
const MAX_SITES = 500;

const errorSchema = z.object({ code: z.string(), message: z.string() });
const flagSchema = z.object({ flag: z.number() });
/** Changes done or refused here that the website has not confirmed yet, and the job each was about. */
const handledSchema = z.array(z.object({ id: z.string(), refused: z.string().nullable(), url: z.string().nullable() }));
type Handled = z.infer<typeof handledSchema>;
type Change = SyncPull['changes'][number];

/** The job a change is about, when it is about its draft. */
function draftUrl({ action }: Change): string | null {
  const { data } = syncActionSchema.safeParse(action);
  return data?.kind.startsWith('draft.') && 'url' in data ? data.url : null;
}

const iso = (date: Date | null) => date?.toISOString() ?? null;

const jobInclude = {
  source: { select: { url: true } },
  captures: { select: { stage: true, draftVersion: true, pageUrl: true, fields: true } },
  history: {
    select: { type: true, from: true, to: true, by: true, at: true, backfilled: true, replyId: true },
    orderBy: [{ at: 'desc' }, { id: 'desc' }],
    take: SYNC_STEPS,
  },
} satisfies Prisma.JobPostInclude;
type JobRow = Prisma.JobPostGetPayload<{ include: typeof jobInclude }>;

/** The one rule for what may leave this computer: a job first found on a website. Chat, email and unknown never do. */
const WEBSITE_ONLY = { origin: 'website', url: { not: null } } satisfies Prisma.JobPostWhereInput;

class CopyStopped extends Error {}

/**
 * Keeps a copy of the website jobs in the owner's website account, so they can be read and decided on a phone with
 * this computer off (docs/plans/mobile.md, M1-4). This gateway holds the data: it sends what changed, and does what
 * the owner did on the copy, and their agent while this gateway was away, through the same services as here.
 */
export class WebsiteSyncService {
  private readonly now: () => number;
  private readonly merge: WebsiteMerge;
  private running: Promise<void> | null = null;
  private nextAsk = 0;
  private nextTry = 0;
  private failures = 0;
  private problem: string | null = null;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly services: Services,
    private readonly logger: Logger,
    private readonly options: WebsiteSyncOptions,
  ) {
    this.now = options.now ?? Date.now;
    this.merge = new WebsiteMerge(prisma);
  }

  async state(): Promise<WebsiteSyncDto> {
    const row = await this.row();
    const state = row === null ? 'off' : row.key === null ? 'removed' : row.syncedAt === null ? 'starting' : 'on';
    return { available: true, state, syncedAt: iso(row?.syncedAt ?? null), problem: row?.key ? this.problem : null };
  }

  /** The owner said yes on the dashboard: their browser brings the website's key, and the first sync starts. */
  async start(key: string): Promise<WebsiteSyncDto> {
    const fresh = { key: encrypt(key, this.options.encryptionKey), syncedAt: null, pushedAt: null, flag: null, handled: [] };
    await this.prisma.websiteSync.upsert({ where: { id: 'self' }, create: fresh, update: fresh });
    this.reset();
    // A sync still running with an older key finishes first; it can no longer save anything.
    void (this.running ?? Promise.resolve()).then(() => this.sync());
    return this.state();
  }

  /** The owner stopped the copy on the dashboard, which also told the website. */
  async stop(): Promise<void> {
    await this.prisma.websiteSync.deleteMany();
    this.reset();
  }

  /** Once a minute: syncs when it is time, when drafts changed here, or when the owner did something on the copy. */
  async tick(): Promise<void> {
    if (this.running || this.now() < this.nextTry) return;
    try {
      const row = await this.row();
      if (!row?.key) return;
      if (row.syncedAt === null || row.pushedAt === null || this.now() >= row.syncedAt.getTime() + EVERY + spread(await gatewayId(this.prisma))) {
        await this.sync();
      } else if (await this.draftsChanged(row.pushedAt)) {
        await this.sync();
      } else if (this.now() >= this.nextAsk) {
        const flag = await this.askFlag(decrypt(row.key, this.options.encryptionKey));
        const waiting = await this.prisma.jobPost.count({ where: { ...WEBSITE_ONLY, draftStatus: { in: ['pending', 'changes_requested'] }, AND: [draftOpenWhere(this.prisma)] } });
        this.nextAsk = this.now() + (waiting > 0 ? ASK_WAITING : ASK_IDLE);
        if (flag !== row.flag) await this.sync();
      }
    } catch (error) {
      await this.failed(error);
    }
  }

  /** One sync at a time; a call during one waits for it. Never throws: a failure is kept for the owner and tried again. */
  sync(): Promise<void> {
    this.running ??= this.runAll()
      .then(() => {
        this.failures = 0;
        this.problem = null;
        // A draft it just sent may be waiting now, so the next ask should not be an hour away.
        this.nextAsk = this.now() + ASK_WAITING;
      })
      .catch((error: unknown) => this.failed(error))
      .finally(() => {
        this.running = null;
      });
    return this.running;
  }

  private async runAll(): Promise<void> {
    while (await this.run());
  }

  /** One round. True when the website has more changes than fitted in it. */
  private async run(): Promise<boolean> {
    const row = await this.row();
    if (!row?.key) return false;
    const stored = row.key;
    const key = decrypt(stored, this.options.encryptionKey);
    // Read before the changes, so one made after this is seen at the next ask.
    const flag = await this.askFlag(key);
    const { changes, firstSyncDone, more, held } = await this.call(key, 'GET', '', syncPullSchema);
    if (!firstSyncDone) {
      await this.merge.all((cursor) => this.call(key, 'GET', `/export${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`, syncExportSchema));
    }

    const handled = handledSchema.catch([]).parse(row.handled);
    const done = new Set(handled.map((item) => item.id));
    for (const [index, change] of changes.entries()) {
      if (done.has(change.id)) continue;
      // An approved draft the agent has sent since must not wake the one here to send it again.
      const url = draftUrl(change);
      const settled = url !== null && changes.slice(index + 1).some((later) => draftUrl(later) === url);
      handled.push({ id: change.id, ...(await this.apply(change, settled)) });
      // Kept before the website hears of it: if telling it fails, the change is not done twice.
      if (!(await this.save(stored, { handled }))) return false;
    }

    const startedAt = new Date(this.now());
    const sent = await this.push(key, firstSyncDone ? row.pushedAt : null, handled, firstSyncDone);
    // Without a flag the next ask finds a difference, so it syncs again.
    if (!(await this.save(stored, { syncedAt: new Date(this.now()), pushedAt: startedAt, flag: held ? null : flag, handled: [] }))) return false;
    this.logger.info({ jobs: sent, changes: changes.length, first: !firstSyncDone }, 'Website jobs synced with the account');
    return more;
  }

  private row() {
    return this.prisma.websiteSync.findUnique({ where: { id: 'self' } });
  }

  /** False when the owner stopped or restarted the copy meanwhile: what this sync knows is then about the old one. */
  private async save(stored: string, data: { syncedAt?: Date; pushedAt?: Date; flag?: string | null; handled: Handled }): Promise<boolean> {
    const { count } = await this.prisma.websiteSync.updateMany({ where: { id: 'self', key: stored }, data });
    return count === 1;
  }

  private reset(): void {
    this.nextAsk = 0;
    this.nextTry = 0;
    this.failures = 0;
    this.problem = null;
  }

  private async failed(error: unknown): Promise<void> {
    if (error instanceof CopyStopped) {
      await this.prisma.websiteSync.updateMany({ where: { key: { not: null } }, data: { key: null, flag: null, handled: [] } });
      this.reset();
      this.logger.info('The owner stopped the copy of website jobs in their account');
      return;
    }
    this.failures += 1;
    this.nextTry = this.now() + Math.min(5 * MINUTE * 2 ** (this.failures - 1), 6 * HOUR);
    this.problem = safeReason(error);
    this.logger.warn({ reason: this.problem, nextTry: new Date(this.nextTry) }, 'Website jobs could not be synced; trying again later');
  }

  /** A website draft or its filled form changed here since the last sync, and the agent has gone quiet. */
  private async draftsChanged(since: Date): Promise<boolean> {
    if (this.now() < since.getTime() + DRAFT_GAP) return false;
    const [drafts, forms] = await Promise.all([
      this.prisma.jobPost.aggregate({ where: { ...WEBSITE_ONLY, draftUpdatedAt: { gt: since } }, _min: { draftUpdatedAt: true }, _max: { draftUpdatedAt: true } }),
      this.prisma.applicationCapture.aggregate({ where: { job: WEBSITE_ONLY, updatedAt: { gt: since } }, _min: { updatedAt: true }, _max: { updatedAt: true } }),
    ]);
    const first = [drafts._min.draftUpdatedAt, forms._min.updatedAt].flatMap((date) => (date ? [date.getTime()] : []));
    const last = [drafts._max.draftUpdatedAt, forms._max.updatedAt].flatMap((date) => (date ? [date.getTime()] : []));
    if (first.length === 0) return false;
    return this.now() - Math.max(...last) >= QUIET || this.now() - Math.min(...first) >= LONGEST_WAIT;
  }

  // ---- What was done on the copy ----

  /** Does one change as the dashboard or agent here would. A refusal is an answer for the owner, not a failure. */
  private async apply({ action: raw, at, by }: Change, settled: boolean): Promise<Omit<Handled[number], 'id'>> {
    const { success, data: action } = syncActionSchema.safeParse(raw);
    if (!success) return { refused: 'Your Job Gateway app does not know this change yet. Update the app on your computer.', url: null };
    const url = action.kind.startsWith('site.') || action.kind === 'instructions' ? null : action.url;
    try {
      await this.perform(action, new Date(at), by, settled);
      return { refused: null, url };
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      return { refused: error.message.slice(0, 500), url };
    }
  }

  private async perform(action: SyncAction, at: Date, by: Change['by'], settled: boolean): Promise<void> {
    const { jobs, drafts, captures, sources, instructions } = this.services;
    switch (action.kind) {
      case 'job.report':
        await this.report(action, by, at);
        return;
      case 'job.update': {
        const job = await this.websiteJob(action.url);
        const { status, ...rest } = action.body;
        // The later decision wins: one made on this computer after the owner's on the phone stands.
        const decidedLater = job.statusChangedAt !== null && job.statusChangedAt > at;
        const body = { ...rest, ...(status && !decidedLater ? { status } : {}) };
        if (Object.keys(body).length > 0) await jobs.update(job.id, body, by, this.decidedAt(at));
        return;
      }
      case 'job.outcome': {
        const { outcome, at: heard } = action.body;
        await jobs.setOutcome((await this.websiteJob(action.url)).id, { outcome, at: heard ? this.decidedAt(new Date(heard)) : this.decidedAt(at) }, by);
        return;
      }
      case 'draft.approve':
        await drafts.approve((await this.websiteJob(action.url)).id, action.body, { quiet: settled });
        return;
      case 'draft.save': {
        const job = await this.websiteJob(action.url);
        if (action.body.status === 'pending' && job.draftUpdatedAt && job.draftUpdatedAt > at) {
          throw new AppError(409, 'CONFLICT', 'The draft was changed on your computer after that, so the newer one stands.');
        }
        // The copy checked its own draft version already; this computer's count is its own, so the newer-wins rule above decides here.
        await drafts.save(job.id, { ...action.body, version: undefined });
        return;
      }
      case 'draft.form':
        await captures.attach((await this.websiteJob(action.url)).id, action.body);
        return;
      case 'draft.sent': {
        const job = await this.websiteJob(action.url);
        // It went out, whatever happened to the draft here since: an approved one must not be sent a second time.
        if (job.draftStatus !== 'sent') await drafts.markSent(job.id, job.draftStatus === 'approved' ? job.draftVersion : action.body.version);
        return;
      }
      case 'draft.changes':
        await drafts.requestChanges((await this.websiteJob(action.url)).id, action.body.version, action.body.note);
        return;
      case 'site.add':
        if (!(await this.findSite(action.url))) await sources.create(action.body, by);
        return;
      case 'site.update':
        await sources.update(await this.siteId(action.url), action.body);
        return;
      case 'site.check': {
        const site = await this.findSite(action.url);
        if (site && !(site.lastCheckedAt && site.lastCheckedAt > at)) await sources.recordCheck(site.id, action.body.note, action.body.needsOwner, at);
        return;
      }
      case 'site.sweep':
        await sources.requestSweep(await this.siteId(action.url));
        return;
      case 'site.remove': {
        const site = await this.findSite(action.url);
        if (site) await sources.remove(site.id);
        return;
      }
      case 'instructions': {
        const current = await this.prisma.platformSetting.findUnique({ where: { platform: action.target } });
        if (current && current.updatedAt > at) throw new AppError(409, 'CONFLICT', 'These instructions were changed on your computer after that, so the newer ones stand.');
        const { instructions: text, sendPolicy } = action.body;
        // "Everything" covers chats and email too, which the copy has no say in: that takes someone at this computer.
        const refused = action.target === 'general' && sendPolicy === 'send' && current?.sendPolicy !== 'send';
        await instructions.setPlatform(action.target, text, refused ? undefined : sendPolicy);
        if (refused) throw new AppError(403, 'FORBIDDEN', 'Your instructions were saved. Letting your agent send everything by itself can only be turned on at your computer.');
      }
    }
  }

  /** When a change was made on the copy, never later than now should the website's clock run ahead of this one. */
  private decidedAt(at: Date): Date {
    return new Date(Math.min(at.getTime(), this.now()));
  }

  /** A job the agent found through the website. An address known here already stays one job. */
  private async report({ url, siteUrl, body }: Extract<SyncAction, { kind: 'job.report' }>, by: Change['by'], at: Date): Promise<void> {
    const { jobs } = this.services;
    const known = await this.prisma.jobPost.findUnique({ where: { url }, select: { id: true, origin: true, statusChangedAt: true } });
    if (!known) {
      const site = siteUrl ? await this.findSite(siteUrl) : null;
      await jobs.create({ ...body, url, sourceId: site?.id, postedAt: body.postedAt ? new Date(body.postedAt) : undefined }, by, { website: true });
      return;
    }
    // Reported as already acted on, and nothing was decided here: the decision counts, so no one applies twice.
    if (known.origin === 'website' && body.status !== 'new' && known.statusChangedAt === null) {
      await jobs.update(known.id, { kind: body.kind, status: body.status, note: body.note }, by, this.decidedAt(at));
    }
  }

  /** A private job at the same address is answered as a missing one, so the website learns nothing about it. */
  private async websiteJob(url: string) {
    const job = await this.prisma.jobPost.findFirst({
      where: { url, origin: 'website' },
      select: { id: true, statusChangedAt: true, draftStatus: true, draftVersion: true, draftUpdatedAt: true },
    });
    if (!job) throw new AppError(404, 'NOT_FOUND', 'This job is not among the website jobs on your computer.');
    return job;
  }

  private findSite(url: string) {
    return this.prisma.source.findUnique({ where: { url }, select: { id: true, lastCheckedAt: true } });
  }

  private async siteId(url: string): Promise<string> {
    const site = await this.findSite(url);
    if (!site) throw new AppError(404, 'NOT_FOUND', 'This website was removed on your computer.');
    return site.id;
  }

  // ---- Sending ----

  /** Sends what changed since (everything when null), oldest first so a repost finds its original. Returns how many jobs went. */
  private async push(key: string, since: Date | null, handled: Handled, firstSyncDone: boolean): Promise<number> {
    const touched = handled.flatMap((item) => (item.url ? [item.url] : []));
    const ids = await this.prisma.jobPost.findMany({
      where: {
        ...WEBSITE_ONLY,
        // Attaching a filled form does not touch its job's own time. A refused change must be undone on the copy.
        ...(since ? { OR: [{ updatedAt: { gte: since } }, { captures: { some: { updatedAt: { gte: since } } } }, { url: { in: touched } }] } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: MAX_JOBS,
      select: { id: true },
    });
    ids.reverse();

    const post = (body: SyncPush) => this.call(key, 'POST', '', syncPushedSchema, body);
    let head: Pick<SyncPush, 'handled' | 'base'> = {
      handled: handled.map(({ id, refused }) => ({ id, refused })),
      base: { sites: await this.sites(), instructions: await this.instructions() },
    };
    let batch: SyncJob[] = [];
    let chars = 0;
    let sent = 0;
    for (let at = 0; at < ids.length; at += SYNC_BATCH) {
      for (const job of await this.jobs(ids.slice(at, at + SYNC_BATCH).map((row) => row.id))) {
        const size = JSON.stringify(job).length;
        if (batch.length >= SYNC_BATCH || (batch.length > 0 && chars + size > SYNC_BATCH_CHARS)) {
          await post({ ...head, jobs: batch, last: false });
          head = {};
          batch = [];
          chars = 0;
        }
        batch.push(job);
        chars += size;
        sent += 1;
      }
    }
    if (firstSyncDone) {
      await post({ ...head, jobs: batch, last: true });
      return sent;
    }
    // The copy takes over only once everything is there.
    const held = await post({ ...head, jobs: batch, last: false });
    if (held.jobs < sent) throw new Error(`The website holds ${String(held.jobs)} of ${String(sent)} jobs after the first sync.`);
    await post({ last: true });
    return sent;
  }

  private async jobs(ids: string[]): Promise<SyncJob[]> {
    const rows = await this.prisma.jobPost.findMany({ where: { id: { in: ids }, ...WEBSITE_ONLY }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], include: jobInclude });
    const originals = await this.prisma.jobPost.findMany({
      where: { id: { in: rows.flatMap((row) => row.duplicateOfId ?? []) }, ...WEBSITE_ONLY },
      select: { id: true, url: true },
    });
    const urlOf = new Map(originals.map((row) => [row.id, row.url]));
    return rows.flatMap((row) => this.checked(syncJobSchema, toSyncJob(row, (row.duplicateOfId && urlOf.get(row.duplicateOfId)) || null), row.id));
  }

  private async sites(): Promise<SyncSite[]> {
    const rows = await this.prisma.source.findMany({ orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: MAX_SITES });
    return rows.flatMap((row) =>
      this.checked(
        syncSiteSchema,
        {
          url: row.url,
          name: row.name,
          searchFor: row.searchFor,
          instructions: row.instructions,
          sendPolicy: row.sendPolicy,
          enabled: row.enabled,
          createdBy: row.createdBy,
          lastCheckedAt: iso(row.lastCheckedAt),
          lastCheckNote: row.lastCheckNote,
          sweepEveryHours: row.sweepEveryHours,
          sweepRequestedAt: iso(row.sweepRequestedAt),
          needsOwner: row.needsOwner,
          createdAt: row.createdAt.toISOString(),
          updatedAt: row.updatedAt.toISOString(),
        },
        row.id,
      ),
    );
  }

  /** Only general and web: what the owner wrote for chats, inboxes and the other apps stays here. */
  private async instructions(): Promise<SyncInstruction[]> {
    const rows = await this.prisma.platformSetting.findMany({ where: { platform: { in: [...SYNC_TARGETS] } } });
    return rows.flatMap((row) =>
      this.checked(syncInstructionSchema, { target: row.platform, instructions: row.instructions, sendPolicy: row.sendPolicy, updatedAt: row.updatedAt.toISOString() }, row.platform),
    );
  }

  /** A record the website would refuse is left out, so it cannot hold up the others. */
  private checked<T>(schema: z.ZodType<T>, value: unknown, id: string): T[] {
    const result = schema.safeParse(value);
    if (result.success) return [result.data];
    this.logger.warn({ id, fields: result.error.issues.map((issue) => issue.path.join('.')) }, 'A website record does not fit the copy and stays on this computer only');
    return [];
  }

  // ---- The website ----

  private async askFlag(key: string): Promise<string> {
    return String((await this.call(key, 'GET', '/flag', flagSchema)).flag);
  }

  private async call<T>(key: string, method: 'GET' | 'POST', path: string, schema: z.ZodType<T>, body?: SyncPush): Promise<T> {
    const response = await (this.options.fetch ?? fetch)(`${this.options.websiteUrl}/api/sync${path}`, {
      method,
      headers: { Authorization: `Bearer ${key}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      redirect: 'error',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT),
    });
    const answer: unknown = await response.json().catch(() => null);
    if (response.ok) return z.object({ data: schema }).parse(answer).data;
    const error = errorSchema.safeParse(answer).data;
    if (response.status === 410 && error?.code === 'SYNC_REMOVED') throw new CopyStopped();
    throw new Error(error?.message ?? `The website answered ${String(response.status)}.`);
  }
}

function toSyncJob(row: JobRow, duplicateOfUrl: string | null): unknown {
  return {
    url: row.url,
    siteUrl: row.source?.url ?? null,
    createdBy: row.createdBy,
    kind: row.kind,
    contact: row.contact,
    text: row.text ?? '',
    postedAt: iso(row.postedAt),
    status: row.status,
    statusChangedAt: iso(row.statusChangedAt),
    note: row.note,
    extracted: row.extracted,
    dedupeKey: row.dedupeKey,
    duplicateOfUrl,
    createdAt: row.createdAt.toISOString(),
    outcome: row.outcome,
    outcomeAt: iso(row.outcomeAt),
    // Newest were read first, so a long history loses its oldest steps. Nothing about an employer's email goes.
    history: row.history.toReversed().map(({ replyId, at, ...step }) => ({ ...step, at: at.toISOString(), fromEmail: replyId !== null })),
    draft: row.draftStatus
      ? {
          channel: row.draftChannel,
          to: row.draftTo,
          subject: row.draftSubject,
          text: row.draftText ?? '',
          status: row.draftStatus,
          note: row.draftNote,
          checks: row.draftChecks ?? [],
          version: row.draftVersion,
          updatedAt: iso(row.draftUpdatedAt),
          approvedAt: iso(row.draftApprovedAt),
          sentAt: iso(row.draftSentAt),
        }
      : null,
    captures: row.captures,
  };
}

/** The same wait for one gateway every time, different between gateways: its id is a random UUID. */
function spread(id: string): number {
  return (Number.parseInt(id.slice(-6), 16) / 0x1000000) * SPREAD;
}
