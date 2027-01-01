import { z } from 'zod';
import type { EmailReply } from '../generated/prisma/client.js';
import { AppError, notFound } from '../lib/errors.js';
import type { PrismaClient } from '../lib/prisma.js';
import { senderClue } from '../lib/reply-match.js';
import { countWaitingReplies, findOpenReplies, findReplyById, markReplyAnswered, markReplyAsked, setReplyJob } from '../models/email-reply.model.js';
import type { Caller } from '../middleware/api-key.js';
import { ANSWERABLE_STATUSES, type ReportReplyBody, type SetReplyJobBody } from '../schemas/api.schema.js';
import type { ExpectedReplyService } from './expected-reply.service.js';
import type { JobDto } from './job-dto.js';
import type { JobQueryService } from './job-query.service.js';

/** An email that may answer an application. It never says which inbox it came to. */
export interface ReplyDto {
  id: string;
  fromName: string | null;
  fromAddress: string | null;
  subject: string | null;
  /** The email's own words, with links replaced by the site they lead to. */
  text: string | null;
  receivedAt: string;
  /** True once the agent said it is unsure: it waits for the owner's answer. */
  asked: boolean;
  /** It names no company the owner applied to: someone has to say which job it is about. */
  unmatched?: true;
  /** With unmatched: whether the sender's next email will be matched to the job chosen. */
  remembers?: boolean;
  /** Applications it may be about, likeliest first. */
  jobs: { jobId: string; title: string | null; company: string | null; status: string; outcome: string | null; appliedAt: string | null }[];
}

export interface ReportedReply {
  /** Whether the job's record changed: not when it already said so, or says something newer. */
  changed: boolean;
  /** An interview or an offer: tell the owner now. */
  tellOwner: boolean;
  job: JobDto | null;
}

const MAX_LISTED = 50;
const OPEN_STATES: ReadonlySet<string> = new Set(['waiting', 'asked', 'unmatched', 'unmatched_asked']);
const UNMATCHED_STATES: ReadonlySet<string> = new Set(['unmatched', 'unmatched_asked']);
const idsSchema = z.array(z.string()).catch([]);
const namesSchema = z.object({ role: z.string().optional().catch(undefined), company: z.string().optional().catch(undefined) }).catch({});

/** Emails the gateway found that may answer an application: the agent reads each one and says what it means. */
export class ReplyService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly jobs: JobQueryService,
    private readonly expected: ExpectedReplyService,
  ) {}

  /** The oldest unanswered ones, how many still wait for the agent, and applications nobody named the company of. */
  async list(): Promise<{ items: ReplyDto[]; total: number; needCompany: { jobId: string; title: string | null }[] }> {
    const [rows, total, needCompany] = await Promise.all([findOpenReplies(this.prisma, MAX_LISTED), countWaitingReplies(this.prisma), this.expected.withoutCompany()]);
    return { items: await this.toDtos(rows), total, needCompany: needCompany.slice(0, MAX_LISTED) };
  }

  /** Records what an email means. A real answer goes on the job, with the email it came from, dated when it arrived. */
  async report(id: string, body: ReportReplyBody, caller: Caller): Promise<ReportedReply> {
    const reply = await findReplyById(this.prisma, id);
    if (!reply) throw notFound('Reply');
    if (!OPEN_STATES.has(reply.state)) throw new AppError(409, 'CONFLICT', 'This email was already answered.');
    if (body.result === 'unsure') {
      await markReplyAsked(this.prisma, id);
      return { changed: false, tellOwner: true, job: null };
    }
    const now = new Date();
    if (body.result === 'not_related' || body.result === 'receipt') {
      // A confirmation shows who will write again, before anything else of it goes.
      if (body.result === 'receipt' && body.jobId) await this.expected.learnSender(body.jobId, senderClue(reply.fromName, reply.fromAddress));
      await markReplyAnswered(this.prisma, id, { result: body.result, jobId: null }, now);
      return { changed: false, tellOwner: false, job: null };
    }
    const at = reply.receivedAt < now ? reply.receivedAt : now;
    // The job first: if this stops half way, the email still waits and reporting it again changes nothing twice.
    const { job, changed } = await this.jobs.recordReply(body.jobId, { outcome: body.result, at, replyId: id }, caller);
    // Saying what it means for a job also said which job it is about.
    if (UNMATCHED_STATES.has(reply.state)) await this.expected.learnSender(body.jobId, senderClue(reply.fromName, reply.fromAddress));
    await markReplyAnswered(this.prisma, id, { result: body.result, jobId: body.jobId }, now);
    return { changed, tellOwner: body.result === 'interview' || body.result === 'offer', job };
  }

  /** Which job an email is about, and its sender is remembered; null when it is not about the one shown. */
  async setJob(id: string, { jobId }: SetReplyJobBody): Promise<void> {
    const reply = await findReplyById(this.prisma, id);
    if (!reply) throw notFound('Reply');
    if (!OPEN_STATES.has(reply.state)) throw new AppError(409, 'CONFLICT', 'This email was already answered.');
    if (jobId === null) {
      await setReplyJob(this.prisma, id, idsSchema.parse(reply.candidates).slice(1), false);
      return;
    }
    const job = await this.prisma.jobPost.findUnique({ where: { id: jobId }, select: { status: true } });
    if (!job) throw notFound('Job');
    if (!ANSWERABLE_STATUSES.includes(job.status)) throw new AppError(409, 'CONFLICT', 'You have not applied for that job, so an email cannot be about it.');
    await setReplyJob(this.prisma, id, [jobId], true);
    await this.expected.learnSender(jobId, senderClue(reply.fromName, reply.fromAddress));
  }

  private async toDtos(rows: EmailReply[]): Promise<ReplyDto[]> {
    const ids = rows.map((row) => idsSchema.parse(row.candidates));
    const jobs = await this.prisma.jobPost.findMany({
      where: { id: { in: [...new Set(ids.flat())] } },
      select: { id: true, extracted: true, status: true, outcome: true, statusChangedAt: true },
    });
    const byId = new Map(
      jobs.map((job) => {
        const { role, company } = namesSchema.parse(job.extracted);
        return [job.id, { jobId: job.id, title: role ?? null, company: company ?? null, status: job.status, outcome: job.outcome, appliedAt: job.statusChangedAt?.toISOString() ?? null }] as const;
      }),
    );
    return rows.map((row, at) => ({
      id: row.id,
      fromName: row.fromName,
      fromAddress: row.fromAddress,
      subject: row.subject,
      text: row.text,
      receivedAt: row.receivedAt.toISOString(),
      asked: row.state === 'asked' || row.state === 'unmatched_asked',
      ...(UNMATCHED_STATES.has(row.state) ? { unmatched: true as const, remembers: senderClue(row.fromName, row.fromAddress) !== null } : {}),
      jobs: (ids[at] ?? []).flatMap((id) => byId.get(id) ?? []),
    }));
  }
}
