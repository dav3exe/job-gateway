import { Prisma } from '../generated/prisma/client.js';
import { decodeCursor, encodeCursor } from '../lib/cursor.js';
import { AppError, notFound } from '../lib/errors.js';
import { isUniqueViolation, type PrismaClient } from '../lib/prisma.js';
import type { GatewayEvents } from '../lib/events.js';
import { sendPolicyTable, type SendPolicyTable } from '../lib/send-policy.js';
import type { Caller } from '../middleware/api-key.js';
import { findJobEvents, type JobEventBy } from '../models/job-event.model.js';
import {
  changeJob,
  countJobsByStatus,
  countJobsSince,
  countJobsWithDraft,
  createJob,
  findJobById,
  findJobByMessageId,
  findJobByUrl,
  findJobsPage,
  jobInclude,
  updateJob,
  type JobOrigin,
  type JobWithMessage,
} from '../models/job.model.js';
import { findPlatformSettings } from '../models/platform-setting.model.js';
import { ANSWERABLE_STATUSES, OUTREACH_STATUSES, type CreateJobBody, type JobOutcome, type JobStatus, type ListJobsQuery, type SetOutcomeBody, type UpdateJobBody } from '../schemas/api.schema.js';
import { toJobDto, toJobEventDto, type JobDto, type JobEventDto } from './job-dto.js';
import { combinedText, fingerprint } from '../lib/job-text.js';
import { findOriginalJob } from './job.service.js';

export type { JobDto } from './job-dto.js';

/** The states an application or outreach can get an answer in. */
/** Far more steps than a job really has; it only bounds the answer. */
const MAX_EVENTS = 200;

const STATUSES: JobStatus[] = ['new', 'shortlisted', 'skipped', 'applied', 'duplicate', 'contacted', 'replied'];

export type JobSummary = Record<JobStatus, number> & {
  /** Drafts waiting for the owner (pending) and approved ones the agent has not sent yet. */
  drafts: { pending: number; approved: number };
  /**
   * Only with ?since=: jobs found after that time (duplicates left out), and jobs decided after it by the
   * status they have now (a job shortlisted and then applied counts once, as applied).
   */
  since?: { at: string; created: number; decided: { shortlisted: number; applied: number; skipped: number } };
};

/** contacted and replied describe reaching out to a lead, so only opportunities may have them. */
function checkStatusFitsKind(status: string, kind: string): void {
  if (OUTREACH_STATUSES.includes(status as JobStatus) && kind !== 'opportunity') {
    throw new AppError(400, 'VALIDATION_ERROR', `Status "${status}" is for opportunities. Set kind to "opportunity" first, or use applied for a job.`);
  }
}

/** What the caller knows about where a job came from. Not part of the API body. */
interface KnownOrigin {
  emailAccountId?: string;
  /** Found by the owner's agent through their website account, so from a website even when no site is named. */
  website?: boolean;
}

/**
 * Recorded once, when the job is created. A report with a web address but no website source may be a lead from a
 * chat the agent did not name, so it is "unknown" and stays on this computer.
 */
function originOf(body: CreateJobBody, caller: Caller | 'gateway', { emailAccountId, website }: KnownOrigin): JobOrigin {
  if (website) return 'website';
  if (body.fromMessageId) return 'chat';
  if (emailAccountId || caller === 'gateway') return 'email';
  return body.sourceId ? 'website' : 'unknown';
}

/** Read and update side of the jobs list, used by the API. */
export class JobQueryService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly events?: GatewayEvents,
  ) {}

  /** The general and platform send settings, read once per request. */
  async policies(): Promise<SendPolicyTable> {
    return sendPolicyTable(await findPlatformSettings(this.prisma));
  }

  async toDto(job: JobWithMessage): Promise<JobDto> {
    return toJobDto(job, await this.policies());
  }

  /**
   * Records a job an agent (or the owner) found on a website, or a lead picked out of one line of a
   * chat message (fromMessageId). Safe to repeat: the same listing url returns the stored job with
   * created false. A repost of a job already listed is stored as "duplicate" pointing at the original.
   */
  async create(
    body: CreateJobBody,
    caller: Caller | 'gateway',
    origin: KnownOrigin = {},
  ): Promise<{ job: JobDto; created: boolean }> {
    if (body.messageId !== undefined) return this.createFromMessage(body, body.messageId, caller);
    // The schema guarantees url and description when messageId is absent.
    if (body.url === undefined || body.description === undefined) throw new AppError(400, 'VALIDATION_ERROR', 'Send url and description.');
    const url = body.url;
    const description = body.description;
    const kind = body.kind ?? 'job';
    checkStatusFitsKind(body.status, kind);
    const existing = await findJobByUrl(this.prisma, url);
    if (existing) return { job: await this.toDto(existing), created: false };
    if (body.sourceId && !(await this.prisma.source.findUnique({ where: { id: body.sourceId }, select: { id: true } }))) {
      throw notFound('Source');
    }
    const digest = body.fromMessageId
      ? await this.prisma.message.findFirst({ where: { id: body.fromMessageId, chat: { monitored: true } }, select: { chatId: true } })
      : null;
    if (body.fromMessageId && !digest) throw notFound('Message');

    const text = combinedText(url, description);
    const dedupeKey = fingerprint(text);
    const original = await findOriginalJob(this.prisma, text, dedupeKey);
    const status = original ? 'duplicate' : body.status;
    const extracted = {
      ...body.extracted,
      role: body.title,
      ...(body.company ? { company: body.company } : {}),
      ...(body.location ? { location: body.location } : {}),
    };
    try {
      const job = await createJob(
        this.prisma,
        {
          url,
          text: description,
          kind,
          contact: body.contact ?? null,
          postedAt: body.postedAt ?? null,
          sourceId: body.sourceId ?? null,
          originMessageId: body.fromMessageId ?? null,
          // Only the gateway's own alert email reader passes this; it is not part of the API body.
          emailAccountId: origin.emailAccountId ?? null,
          createdBy: caller,
          origin: originOf(body, caller, origin),
          status,
          duplicateOfId: original?.id ?? null,
          // A job reported as already acted on counts as decided, so it shows in the decisions list.
          statusChangedAt: status !== 'new' && status !== 'duplicate' ? new Date() : null,
          note: body.note ?? null,
          extracted,
          dedupeKey,
        },
        { chatId: digest?.chatId ?? null },
      );
      if (!original) {
        this.events?.emit('job.created', {
          jobId: job.id,
          messageId: null,
          sourceId: job.sourceId,
          source: job.originMessage ? job.originMessage.chat.role : 'website',
          sentAt: (job.postedAt ?? job.createdAt).toISOString(),
        });
      }
      return { job: await this.toDto(job), created: true };
    } catch (error) {
      // Two reports of the same listing at the same moment: the other one won.
      if (!isUniqueViolation(error)) throw error;
      const winner = await findJobByUrl(this.prisma, url);
      if (!winner) throw error;
      return { job: await this.toDto(winner), created: false };
    }
  }

  /**
   * A job or opportunity the agent picked out of a stored message in a watched chat. If the gateway
   * (or an earlier report) already listed that message, it is updated with the kind, contact and
   * extracted fields sent, and returned with created false.
   */
  private async createFromMessage(body: CreateJobBody, messageId: string, caller: Caller | 'gateway'): Promise<{ job: JobDto; created: boolean }> {
    const message = await this.prisma.message.findFirst({
      where: { id: messageId, chat: { monitored: true } },
      select: { id: true, text: true, ocrText: true, transcript: true, sentAt: true, chat: { select: { id: true, role: true } } },
    });
    if (!message) throw notFound('Message');
    const extracted = {
      ...body.extracted,
      role: body.title,
      ...(body.company ? { company: body.company } : {}),
      ...(body.location ? { location: body.location } : {}),
    };
    const existing = await findJobByMessageId(this.prisma, messageId);
    if (existing) {
      checkStatusFitsKind(existing.status, body.kind ?? existing.kind);
      const previous = existing.extracted !== null && typeof existing.extracted === 'object' && !Array.isArray(existing.extracted) ? existing.extracted : {};
      const job = await updateJob(this.prisma, existing.id, {
        ...(body.kind !== undefined ? { kind: body.kind } : {}),
        ...(body.contact !== undefined ? { contact: body.contact } : {}),
        ...(body.note !== undefined ? { note: body.note } : {}),
        extracted: { ...previous, ...extracted },
      });
      return { job: await this.toDto(job), created: false };
    }
    const kind = body.kind ?? 'job';
    checkStatusFitsKind(body.status, kind);
    const text = combinedText(message.text, message.ocrText, message.transcript, body.description);
    const dedupeKey = fingerprint(text);
    const original = await findOriginalJob(this.prisma, text, dedupeKey);
    const status = original ? 'duplicate' : body.status;
    try {
      const job = await createJob(
        this.prisma,
        {
          messageId,
          origin: 'chat',
          createdBy: caller,
          kind,
          contact: body.contact ?? null,
          status,
          duplicateOfId: original?.id ?? null,
          statusChangedAt: status !== 'new' && status !== 'duplicate' ? new Date() : null,
          note: body.note ?? null,
          extracted,
          dedupeKey,
        },
        { chatId: message.chat.id },
      );
      if (!original) {
        this.events?.emit('job.created', { jobId: job.id, messageId, sourceId: null, source: message.chat.role, sentAt: message.sentAt.toISOString() });
      }
      return { job: await this.toDto(job), created: true };
    } catch (error) {
      // The gateway's own detection listed the same message at the same moment.
      if (!isUniqueViolation(error)) throw error;
      const winner = await findJobByMessageId(this.prisma, messageId);
      if (!winner) throw error;
      return { job: await this.toDto(winner), created: false };
    }
  }

  async list(query: ListJobsQuery): Promise<{ items: JobDto[]; nextCursor: string | null }> {
    const cursor = query.cursor ? decodeCursor(query.cursor) : undefined;
    const [rows, table] = await Promise.all([findJobsPage(this.prisma, query, cursor, query.limit), this.policies()]);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: page.map((row) => toJobDto(row, table)),
      nextCursor:
        rows.length > query.limit && last
          ? encodeCursor({ at: (query.sort === 'decided' ? last.statusChangedAt : null) ?? last.createdAt, id: last.id })
          : null,
    };
  }

  /** Counts per status (every status, 0 when none) and drafts waiting, for one kind or all jobs. */
  async summary(kind?: 'job' | 'opportunity', since?: Date): Promise<JobSummary> {
    const [counts, pending, approved, changed] = await Promise.all([
      countJobsByStatus(this.prisma, kind),
      countJobsWithDraft(this.prisma, 'pending', kind),
      countJobsWithDraft(this.prisma, 'approved', kind),
      since ? countJobsSince(this.prisma, since, kind) : undefined,
    ]);
    const byStatus = Object.fromEntries(STATUSES.map((status) => [status, counts[status] ?? 0])) as Record<JobStatus, number>;
    const summary: JobSummary = { ...byStatus, drafts: { pending, approved } };
    if (since && changed) {
      summary.since = {
        at: since.toISOString(),
        created: changed.created,
        decided: {
          shortlisted: changed.decided.shortlisted ?? 0,
          applied: changed.decided.applied ?? 0,
          skipped: changed.decided.skipped ?? 0,
        },
      };
    }
    return summary;
  }

  /** Jobs by id in the given order (used to return search hits); unknown ids are left out. */
  async byIds(ids: string[]): Promise<JobDto[]> {
    if (ids.length === 0) return [];
    const [rows, table] = await Promise.all([this.prisma.jobPost.findMany({ where: { id: { in: ids } }, include: jobInclude }), this.policies()]);
    const byId = new Map(rows.map((row) => [row.id, row]));
    return ids.flatMap((id) => {
      const row = byId.get(id);
      return row ? [toJobDto(row, table)] : [];
    });
  }

  async get(id: string): Promise<JobDto> {
    const job = await findJobById(this.prisma, id);
    if (!job) throw notFound('Job');
    return this.toDto(job);
  }

  /** by and at say who decided and when: a decision made on the phone is dated then, not when it reached this computer. */
  async update(id: string, body: UpdateJobBody, by: JobEventBy, at = new Date()): Promise<JobDto> {
    const job = await changeJob(
      this.prisma,
      id,
      { status: body.status, by, at },
      {
        ...(body.note !== undefined ? { note: body.note } : {}),
        ...(body.extracted !== undefined ? { extracted: body.extracted ?? Prisma.DbNull } : {}),
        ...(body.kind !== undefined ? { kind: body.kind } : {}),
        ...(body.contact !== undefined ? { contact: body.contact } : {}),
      },
      (existing) => {
        // changeJob writes only to the status it read here, so of two agents claiming one job, one gets this 409.
        if (body.ifStatus !== undefined && existing.status !== body.ifStatus) {
          throw new AppError(409, 'CONFLICT', `This job is "${existing.status}" now, not "${body.ifStatus}": someone else changed it. Read it again with get_job and leave it unless it is still yours to work on.`);
        }
        checkStatusFitsKind(body.status ?? existing.status, body.kind ?? existing.kind);
      },
    );
    if (!job) throw notFound('Job');
    return this.toDto(job);
  }

  /** How an application or outreach went; null takes it back. The same outcome again changes nothing, or only its date when at is given. */
  async setOutcome(id: string, { outcome, at }: SetOutcomeBody, by: JobEventBy): Promise<JobDto> {
    const job = await changeJob(this.prisma, id, { outcome, by, at: at ?? new Date(), redate: at !== undefined }, {}, (existing) => {
      if (outcome === null) return;
      if (outcome === 'replied' && existing.kind === 'opportunity') {
        throw new AppError(400, 'VALIDATION_ERROR', 'For an opportunity, record a reply as its status: set status "replied" instead.');
      }
      if (!ANSWERABLE_STATUSES.includes(existing.status)) {
        throw new AppError(409, 'CONFLICT', `This one is still "${existing.status}". Mark it applied (or contacted, for an opportunity) before recording how it went.`);
      }
    });
    if (!job) throw notFound('Job');
    return this.toDto(job);
  }

  /**
   * What an employer's email said, dated when it arrived. It never replaces something newer (what the owner recorded
   * after that email came), and a plain reply never replaces an interview or a decision. Says whether it changed anything.
   */
  async recordReply(id: string, { outcome, at, replyId }: { outcome: JobOutcome; at: Date; replyId: string }, by: JobEventBy): Promise<{ job: JobDto; changed: boolean }> {
    const job = await findJobById(this.prisma, id);
    if (!job) throw notFound('Job');
    if (!ANSWERABLE_STATUSES.includes(job.status)) {
      throw new AppError(409, 'CONFLICT', `This one is still "${job.status}", so it cannot have a reply. Check the job, or mark it applied first if it was.`);
    }
    const lead = outcome === 'replied' && job.kind === 'opportunity';
    const newer = job.outcomeAt !== null && job.outcomeAt > at;
    const changes = lead ? job.status === 'contacted' : outcome !== job.outcome && !newer && (outcome !== 'replied' || job.outcome === null);
    if (!changes) return { job: await this.toDto(job), changed: false };
    const changed = await changeJob(this.prisma, id, { ...(lead ? { status: 'replied' } : { outcome }), by, at, replyId });
    if (!changed) throw notFound('Job');
    return { job: await this.toDto(changed), changed: true };
  }

  /** What happened to a job, oldest first. */
  async history(id: string): Promise<{ items: JobEventDto[] }> {
    if (!(await this.prisma.jobPost.findUnique({ where: { id }, select: { id: true } }))) throw notFound('Job');
    return { items: (await findJobEvents(this.prisma, id, MAX_EVENTS)).map(toJobEventDto) };
  }
}
