import { DRAFT_CLOSED_MESSAGE, isDraftClosed } from '../lib/draft-rules.js';
import { AppError, notFound } from '../lib/errors.js';
import { checkWriting, hasMustFix, mustFixMessage } from '../lib/writing-checks.js';
import type { GatewayEvents } from '../lib/events.js';
import type { PrismaClient } from '../lib/prisma.js';
import { findJobById, updateDraftIfCurrent, updateJob } from '../models/job.model.js';
import type { ApproveDraftBody, SaveDraftBody } from '../schemas/api.schema.js';
import type { CaptureService } from './capture.service.js';
import type { JobDto } from './job-dto.js';
import type { JobQueryService } from './job-query.service.js';

/**
 * One outreach or application message per job, and the owner's approval of it. The agent saves a
 * draft (pending), the owner approves the exact version they saw (or edits it, or sends it back with
 * a note), and the agent sends that text and marks it sent. Where the send setting is "send", the agent
 * records what it sent straight away. Every change raises the version, so an approval or a "sent"
 * only applies to the text it was given for.
 */
export class DraftService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly jobs: JobQueryService,
    private readonly events?: GatewayEvents,
    /** The filled application forms attached to drafts; a new draft clears them. */
    private readonly captures?: Pick<CaptureService, 'clear'>,
  ) {}

  /**
   * Saves (or replaces) the draft, with what the writing checks find in it. A new draft is never approved,
   * whatever was approved before, and the filled form attached to the old draft goes with it. A draft recorded
   * as already sent is kept with its findings, never refused for them. It is refused, though, unless the owner's
   * setting for the job is send: where it is draft, a message counts as sent only after the owner approved it
   * (markSent), so text a listing talked an agent into cannot be recorded as sent behind the owner's back.
   */
  async save(id: string, body: SaveDraftBody): Promise<JobDto> {
    if (!(await findJobById(this.prisma, id))) throw notFound('Job');
    if (body.status === 'sent' && (await this.jobs.get(id)).effectiveSendPolicy !== 'send') {
      throw new AppError(409, 'CONFLICT', 'The owner has not allowed you to send this one yourself. Save it as pending, wait for their approval, then mark that version sent.');
    }
    const now = new Date();
    const checks = checkWriting({ text: body.text, subject: body.subject ?? null, channel: body.channel });
    const draft = {
      draftChannel: body.channel,
      draftTo: body.to,
      draftSubject: body.subject ?? null,
      draftText: body.text,
      draftStatus: body.status,
      draftNote: null,
      draftChecks: checks,
      draftVersion: { increment: 1 },
      draftUpdatedAt: now,
      draftApprovedAt: null,
      draftSentAt: body.status === 'sent' ? now : null,
    };
    if (body.version !== undefined && !(await updateDraftIfCurrent(this.prisma, id, { version: body.version }, draft))) {
      const current = await findJobById(this.prisma, id);
      if (!current) throw notFound('Job');
      throw new AppError(409, 'CONFLICT', `The draft changed since you saw it (now version ${String(current.draftVersion)}). Read the job again before you save over it.`);
    }
    const job = body.version === undefined ? await updateJob(this.prisma, id, draft) : await findJobById(this.prisma, id);
    if (!job) throw notFound('Job');
    if (job.captures.length > 0 && this.captures) {
      await this.captures.clear(id);
      return this.jobs.get(id);
    }
    return this.jobs.toDto(job);
  }

  /**
   * Owner only. Approves the version the owner saw; edited text or subject replaces the agent's. Refused while
   * the text that would be sent still has a must-fix finding (a blank placeholder, chat leftovers), and for a
   * website form until the agent attached the filled form, so the owner never approves a form they have not seen.
   * Refused too once the job is marked applied, or the agent would send an application that already went out.
   * quiet: the agent is not told, because the draft was dealt with after this approval already.
   */
  async approve(id: string, body: ApproveDraftBody, { quiet = false } = {}): Promise<JobDto> {
    const current = await findJobById(this.prisma, id);
    if (!current) throw notFound('Job');
    const text = body.text ?? current.draftText ?? '';
    const subject = body.subject !== undefined ? body.subject : current.draftSubject;
    const checks = checkWriting({ text, subject, channel: current.draftChannel });
    if (current.draftVersion === body.version && hasMustFix(checks)) throw new AppError(409, 'CONFLICT', mustFixMessage(checks));
    if (current.draftVersion === body.version && current.draftChannel === 'form' && !current.captures.some((capture) => capture.stage === 'before_submit')) {
      throw new AppError(409, 'CONFLICT', 'Your agent has not attached the filled form yet. Approve it once you can see what it entered.');
    }
    const now = new Date();
    const ok = await updateDraftIfCurrent(
      this.prisma,
      id,
      { version: body.version, statuses: ['pending', 'changes_requested'], open: !quiet },
      {
        draftStatus: 'approved',
        draftApprovedAt: now,
        draftUpdatedAt: now,
        draftNote: null,
        draftChecks: checks,
        draftVersion: { increment: 1 },
        ...(body.text !== undefined ? { draftText: body.text } : {}),
        ...(body.subject !== undefined ? { draftSubject: body.subject } : {}),
      },
    );
    if (!ok) await this.explainMismatch(id, body.version, 'approve');
    const job = await this.jobs.get(id);
    if (!quiet) this.events?.emit('draft.approved', { jobId: id, draftVersion: job.draft?.version ?? body.version + 1 });
    return job;
  }

  /** Owner only. Sends a waiting draft back to the agent with what to change. */
  async requestChanges(id: string, version: number, note: string): Promise<JobDto> {
    const ok = await updateDraftIfCurrent(
      this.prisma,
      id,
      { version, statuses: ['pending'], open: true },
      { draftStatus: 'changes_requested', draftNote: note, draftUpdatedAt: new Date(), draftVersion: { increment: 1 } },
    );
    if (!ok) await this.explainMismatch(id, version, 'send back');
    const job = await this.jobs.get(id);
    this.events?.emit('draft.changes_requested', { jobId: id, draftVersion: job.draft?.version ?? version + 1 });
    return job;
  }

  /** The agent sent the approved text: marks that version sent. Refused for text with a must-fix finding. */
  async markSent(id: string, version: number): Promise<JobDto> {
    const current = await findJobById(this.prisma, id);
    if (!current) throw notFound('Job');
    const checks = checkWriting({ text: current.draftText ?? '', subject: current.draftSubject, channel: current.draftChannel });
    if (current.draftVersion === version && current.draftStatus === 'approved' && hasMustFix(checks)) {
      throw new AppError(409, 'CONFLICT', mustFixMessage(checks));
    }
    const now = new Date();
    const ok = await updateDraftIfCurrent(
      this.prisma,
      id,
      { version, statuses: ['approved'] },
      { draftStatus: 'sent', draftSentAt: now, draftUpdatedAt: now, draftVersion: { increment: 1 } },
    );
    if (!ok) await this.explainMismatch(id, version, 'mark as sent');
    return this.jobs.get(id);
  }

  /** Nothing matched: say whether the job is missing, has no draft, or the draft moved on. */
  private async explainMismatch(id: string, version: number, action: string): Promise<never> {
    const job = await findJobById(this.prisma, id);
    if (!job) throw notFound('Job');
    if (!job.draftStatus) throw new AppError(409, 'CONFLICT', 'This job has no draft yet.');
    if (job.draftVersion !== version) {
      throw new AppError(409, 'CONFLICT', `The draft changed since you saw it (now version ${String(job.draftVersion)}). Read it again before you ${action} it.`);
    }
    if (action !== 'mark as sent' && isDraftClosed(job, job.draftUpdatedAt)) throw new AppError(409, 'CONFLICT', DRAFT_CLOSED_MESSAGE);
    const done: Record<string, string> = { approve: 'approved', 'send back': 'sent back', 'mark as sent': 'marked as sent' };
    throw new AppError(409, 'CONFLICT', `A draft that is ${job.draftStatus.replace('_', ' ')} cannot be ${done[action] ?? action}.`);
  }
}
