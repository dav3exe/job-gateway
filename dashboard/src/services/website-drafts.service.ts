import type { Prisma } from '@/generated/prisma/client';
import { ApiError } from '@/lib/api-error';
import { inTransaction, type DbClient } from '@/lib/db';
import { DRAFT_CLOSED_MESSAGE, isDraftClosed } from '@/shared/draft-rules';
import { secretFieldMessage, stageMismatchMessage } from '@/shared/capture-rules';
import type { ApproveDraftBody, CaptureBody, SaveDraftBody } from '@/shared/website.schema';
import { checkWriting, hasMustFix, mustFixMessage } from '@/shared/writing-checks';
import { deleteBlobs } from '@/lib/blob-store';
import { resolveSendPolicy } from '@/shared/send-policy';
import { NO_SCREENSHOT, screenshotPaths } from './screenshots.service';
import { draftOpenWhere, findJob, getJob, type WebsiteJobDto, type WebsiteJobRow } from './website-jobs.service';
import { sendPolicies } from './website-instructions.service';

/** One draft per job and the owner's approval of it: the same steps and refusals as the gateway's DraftService. */

const conflict = (message: string) => new ApiError(409, 'CONFLICT', message);

/** Saves or replaces the draft. It starts unapproved, and the form attached to the old one goes with it. */
export async function saveDraft(db: DbClient, userId: string, id: string, body: SaveDraftBody): Promise<WebsiteJobDto> {
  // Recording a message as already sent is allowed only where the owner's setting is send: otherwise it is sent
  // after the owner approved it (markDraftSent), so text a listing talked an agent into cannot skip the approval.
  if (body.status === 'sent') {
    const job = await db.websiteJob.findFirst({ where: { id, userId }, select: { source: { select: { sendPolicy: true } } } });
    if (!job) throw new ApiError(404, 'NOT_FOUND', 'Job not found.');
    if (resolveSendPolicy(await sendPolicies(db, userId), 'web', job.source?.sendPolicy) !== 'send') {
      throw new ApiError(409, 'CONFLICT', 'The owner has not allowed you to send this one yourself. Save it as pending, wait for their approval, then mark that version sent.');
    }
  }
  const now = new Date();
  const forget: string[] = [];
  // The job first, as attachCapture does, so the two wait for each other instead of deadlocking.
  await inTransaction(db, async (tx) => {
    const result = await tx.websiteJob.updateMany({
      where: { id, userId, ...(body.version !== undefined ? { draftVersion: body.version } : {}) },
      data: {
        draftChannel: body.channel,
        draftTo: body.to,
        draftSubject: body.subject ?? null,
        draftText: body.text,
        draftStatus: body.status,
        draftNote: null,
        draftChecks: checkWriting({ text: body.text, subject: body.subject ?? null, channel: body.channel }),
        draftVersion: { increment: 1 },
        draftUpdatedAt: now,
        draftApprovedAt: null,
        draftSentAt: body.status === 'sent' ? now : null,
      },
    });
    // Nothing saved: keep the old draft's forms, and say why.
    if (result.count === 0) {
      const job = await tx.websiteJob.findFirst({ where: { id, userId }, select: { draftVersion: true } });
      if (!job) throw new ApiError(404, 'NOT_FOUND', 'Job not found.');
      throw conflict(`The draft changed since you saw it (now version ${String(job.draftVersion)}). Read the job again before you save over it.`);
    }
    forget.push(...(await screenshotPaths(tx, { job: { id, userId } })));
    await tx.websiteCapture.deleteMany({ where: { job: { id, userId } } });
  });
  await deleteBlobs(forget);
  return getJob(db, userId, id);
}

type Action = 'approve' | 'send back' | 'mark as sent';
const DONE: Record<Action, string> = { approve: 'approved', 'send back': 'sent back', 'mark as sent': 'marked as sent' };

/** Why this version cannot take this action: the draft is missing, moved on, or in the wrong state. */
function mismatch(job: WebsiteJobRow, version: number, action: Action): ApiError {
  if (!job.draftStatus) return conflict('This job has no draft yet.');
  if (job.draftVersion !== version) {
    return conflict(`The draft changed since you saw it (now version ${String(job.draftVersion)}). Read it again before you ${action} it.`);
  }
  if (action !== 'mark as sent' && isDraftClosed(job, job.draftUpdatedAt)) return conflict(DRAFT_CLOSED_MESSAGE);
  return conflict(`A draft that is ${job.draftStatus.replace('_', ' ')} cannot be ${DONE[action]}.`);
}

/**
 * Moves the draft on only if it is still this version and in one of these states, in one statement. One closed by
 * applying without it can only be marked sent.
 */
async function moveDraft(
  db: DbClient,
  userId: string,
  id: string,
  current: { version: number; statuses: string[]; action: Action },
  data: Prisma.WebsiteJobUpdateManyMutationInput,
): Promise<WebsiteJobDto> {
  const { count } = await db.websiteJob.updateMany({
    where: { id, userId, draftVersion: current.version, draftStatus: { in: current.statuses }, ...(current.action === 'mark as sent' ? {} : { AND: [draftOpenWhere(db)] }) },
    data: { ...data, draftUpdatedAt: new Date(), draftVersion: { increment: 1 } },
  });
  if (count === 0) throw mismatch(await findJob(db, userId, id), current.version, current.action);
  return getJob(db, userId, id);
}

/**
 * Owner only. Approves the version the owner saw, with their edits if any. Refused while the text still has a
 * must-fix finding, and for a website form until the agent attached the filled form.
 */
export async function approveDraft(db: DbClient, userId: string, id: string, body: ApproveDraftBody): Promise<WebsiteJobDto> {
  const job = await findJob(db, userId, id);
  const text = body.text ?? job.draftText ?? '';
  const subject = body.subject !== undefined ? body.subject : job.draftSubject;
  const checks = checkWriting({ text, subject, channel: job.draftChannel });
  if (job.draftVersion === body.version) {
    if (hasMustFix(checks)) throw conflict(mustFixMessage(checks));
    if (job.draftChannel === 'form' && !job.captures.some((capture) => capture.stage === 'before_submit')) {
      throw conflict('Your agent has not attached the filled form yet. Approve it once you can see what it entered.');
    }
  }
  return moveDraft(db, userId, id, { version: body.version, statuses: ['pending', 'changes_requested'], action: 'approve' }, {
    draftStatus: 'approved',
    draftApprovedAt: new Date(),
    draftNote: null,
    draftChecks: checks,
    draftText: body.text,
    draftSubject: body.subject,
  });
}

/** Owner only. Sends a waiting draft back to the agent with what to change. */
export function requestDraftChanges(db: DbClient, userId: string, id: string, version: number, note: string): Promise<WebsiteJobDto> {
  return moveDraft(db, userId, id, { version, statuses: ['pending'], action: 'send back' }, { draftStatus: 'changes_requested', draftNote: note });
}

/** The agent sent exactly the approved text. Refused for text with a must-fix finding. */
export async function markDraftSent(db: DbClient, userId: string, id: string, version: number): Promise<WebsiteJobDto> {
  const job = await findJob(db, userId, id);
  const checks = checkWriting({ text: job.draftText ?? '', subject: job.draftSubject, channel: job.draftChannel });
  if (job.draftVersion === version && job.draftStatus === 'approved' && hasMustFix(checks)) throw conflict(mustFixMessage(checks));
  return moveDraft(db, userId, id, { version, statuses: ['approved'], action: 'mark as sent' }, { draftStatus: 'sent', draftSentAt: new Date() });
}

/** What the agent entered in a website's form, for the draft version it read. One per stage; sending it again replaces it. */
export async function attachCapture(db: DbClient, userId: string, id: string, body: CaptureBody): Promise<WebsiteJobDto> {
  const refused = secretFieldMessage(body.fields);
  const forget: string[] = [];
  await inTransaction(db, async (tx) => {
    // Writing the version back locks the job, so a draft saved at the same moment cannot end up with the old form.
    const { count } = await tx.websiteJob.updateMany({ where: { id, userId, draftVersion: body.version }, data: { draftVersion: body.version } });
    const job = await tx.websiteJob.findFirst({ where: { id, userId }, select: { draftStatus: true, draftVersion: true } });
    if (!job) throw new ApiError(404, 'NOT_FOUND', 'Job not found.');
    if (!job.draftStatus) throw conflict('Save the draft with save_draft first, then attach the filled form to it.');
    if (count === 0) throw conflict(`The draft changed since you read it (now version ${String(job.draftVersion)}). Read it again.`);
    const wrong = stageMismatchMessage(body.stage, job.draftStatus);
    if (wrong) throw conflict(wrong);
    if (refused) throw new ApiError(400, 'VALIDATION_ERROR', refused);
    // New fields need a new screenshot: the one sent with the old fields is deleted, as on the gateway.
    const data = { draftVersion: body.version, pageUrl: body.pageUrl, fields: body.fields, ...NO_SCREENSHOT };
    forget.push(...(await screenshotPaths(tx, { jobId: id, stage: body.stage })));
    await tx.websiteCapture.upsert({
      where: { jobId_stage: { jobId: id, stage: body.stage } },
      create: { jobId: id, stage: body.stage, ...data },
      update: data,
    });
  });
  await deleteBlobs(forget);
  return getJob(db, userId, id);
}
