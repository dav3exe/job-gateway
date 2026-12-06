import { AppError, notFound } from '../lib/errors.js';
import type { GatewayEvents } from '../lib/events.js';
import type { PrismaClient } from '../lib/prisma.js';
import { findJobById, updateDraftIfCurrent, updateJob } from '../models/job.model.js';
import type { ApproveDraftBody, SaveDraftBody } from '../schemas/api.schema.js';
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
  ) {}

  /** Saves (or replaces) the draft. A new draft is never approved, whatever was approved before. */
  async save(id: string, body: SaveDraftBody): Promise<JobDto> {
    if (!(await findJobById(this.prisma, id))) throw notFound('Job');
    const now = new Date();
    const job = await updateJob(this.prisma, id, {
      draftChannel: body.channel,
      draftTo: body.to,
      draftSubject: body.subject ?? null,
      draftText: body.text,
      draftStatus: body.status,
      draftNote: null,
      draftVersion: { increment: 1 },
      draftUpdatedAt: now,
      draftApprovedAt: null,
      draftSentAt: body.status === 'sent' ? now : null,
    });
    return this.jobs.toDto(job);
  }

  /** Owner only. Approves the version the owner saw; edited text or subject replaces the agent's. */
  async approve(id: string, body: ApproveDraftBody): Promise<JobDto> {
    const now = new Date();
    const ok = await updateDraftIfCurrent(
      this.prisma,
      id,
      { version: body.version, statuses: ['pending', 'changes_requested'] },
      {
        draftStatus: 'approved',
        draftApprovedAt: now,
        draftUpdatedAt: now,
        draftNote: null,
        draftVersion: { increment: 1 },
        ...(body.text !== undefined ? { draftText: body.text } : {}),
        ...(body.subject !== undefined ? { draftSubject: body.subject } : {}),
      },
    );
    if (!ok) await this.explainMismatch(id, body.version, 'approve');
    const job = await this.jobs.get(id);
    this.events?.emit('draft.approved', { jobId: id, draftVersion: job.draft?.version ?? body.version + 1 });
    return job;
  }

  /** Owner only. Sends a waiting draft back to the agent with what to change. */
  async requestChanges(id: string, version: number, note: string): Promise<JobDto> {
    const ok = await updateDraftIfCurrent(
      this.prisma,
      id,
      { version, statuses: ['pending'] },
      { draftStatus: 'changes_requested', draftNote: note, draftUpdatedAt: new Date(), draftVersion: { increment: 1 } },
    );
    if (!ok) await this.explainMismatch(id, version, 'send back');
    const job = await this.jobs.get(id);
    this.events?.emit('draft.changes_requested', { jobId: id, draftVersion: job.draft?.version ?? version + 1 });
    return job;
  }

  /** The agent sent the approved text: marks that version sent. */
  async markSent(id: string, version: number): Promise<JobDto> {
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
    const done: Record<string, string> = { approve: 'approved', 'send back': 'sent back', 'mark as sent': 'marked as sent' };
    throw new AppError(409, 'CONFLICT', `A draft that is ${job.draftStatus.replace('_', ' ')} cannot be ${done[action] ?? action}.`);
  }
}
