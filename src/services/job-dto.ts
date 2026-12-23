import { extractEmails, extractLinks } from '../lib/extract.js';
import { resolveSendPolicy, type PolicyPlatform, type SendPolicy, type SendPolicyTable } from '../lib/send-policy.js';
import type { JobEventWithReply } from '../models/job-event.model.js';
import type { JobWithMessage } from '../models/job.model.js';
import { isTelegramJid } from '../telegram/normalize.js';
import { z } from 'zod';
import { captureStageSchema } from '../schemas/api.schema.js';
import { combinedText } from '../lib/job-text.js';
import { checkWriting, storedWritingChecksSchema, type WritingCheck } from '../lib/writing-checks.js';

export interface DraftDto {
  /** email | x | linkedin | telegram | whatsapp | form | other */
  channel: string | null;
  to: string | null;
  subject: string | null;
  text: string | null;
  /** pending (waiting for the owner) | approved (send exactly this text) | changes_requested | sent */
  status: string;
  /** The owner's reason when they sent it back. */
  note: string | null;
  /** Send this back with an approval or change request; it goes up on every change. */
  version: number;
  updatedAt: string | null;
  approvedAt: string | null;
  sentAt: string | null;
  /**
   * What the writing checks found when this text was saved: must_fix findings stop approval and marking sent;
   * worth_a_look ones are for the agent to fix and the owner to see. Empty when the text is clean.
   */
  checks: WritingCheck[];
  /**
   * What the agent entered in a website application form for this draft: before_submit (the filled form)
   * and after_submit (the page after sending), each at most once. The screenshot is served to the owner only.
   */
  captures: CaptureDto[];
}

export interface CaptureDto {
  /** For the owner's file link (kind application-capture) when hasScreenshot. */
  id: string;
  stage: 'before_submit' | 'after_submit';
  pageUrl: string;
  fields: { label: string; value: string }[];
  hasScreenshot: boolean;
  draftVersion: number;
  updatedAt: string;
}

/** One step in a job's life. */
export interface JobEventDto {
  /** found | status | outcome */
  type: string;
  from: string | null;
  /** The new status or outcome; null when an outcome was taken back. */
  to: string | null;
  /** owner | agent | gateway, or null when it is not known. */
  by: string | null;
  at: string;
  /** Worked out later from the job's state, so steps before it may be missing. */
  backfilled: boolean;
  /** The employer's email the agent read this from, or null. */
  email: { from: string | null; subject: string | null; receivedAt: string } | null;
}

export function toJobEventDto(event: JobEventWithReply): JobEventDto {
  const { reply } = event;
  return {
    type: event.type,
    from: event.from,
    to: event.to,
    by: event.by,
    at: event.at.toISOString(),
    backfilled: event.backfilled,
    email: reply ? { from: reply.fromName ?? reply.fromAddress, subject: reply.subject, receivedAt: reply.receivedAt.toISOString() } : null,
  };
}

export interface JobDto {
  id: string;
  status: string;
  note: string | null;
  extracted: unknown;
  duplicateOfId: string | null;
  /** gateway (found in a chat) | agent | owner */
  createdBy: string;
  /** job (a post to apply to) | opportunity (a lead to reach out to directly) */
  kind: string;
  /** For an opportunity: who to reach (X handle, email, site). */
  contact: string | null;
  /** The website source an agent found it on, if it said. */
  sourceId: string | null;
  /**
   * Whether the agent may send the application or message itself (send) or must draft it for the owner
   * to approve (draft), worked out from the job's chat or website, its platform and general settings.
   */
  effectiveSendPolicy: SendPolicy;
  /** The current outreach or application draft, or null. */
  draft: DraftDto | null;
  createdAt: string;
  updatedAt: string;
  statusChangedAt: string | null;
  /** How the application or outreach went, once the owner heard: replied | interview | offer | not_selected. */
  outcome: string | null;
  outcomeAt: string | null;
  post: {
    /** The chat message that is the post, for chat jobs; null otherwise. */
    messageId: string | null;
    /** For a lead picked out of one line of a longer message (a digest): that message. */
    originMessageId: string | null;
    /** The chat it was posted in (or picked out of); join with GET /api/instructions. */
    chatId: string | null;
    /** job_source | self for chat jobs and leads, website for jobs from a website or alert email. */
    source: string | null;
    /** The group's name, or the website source's name (else the listing's host). */
    chatName: string | null;
    /** whatsapp | telegram | web (an agent's website report) | email (a job alert email) */
    platform: string;
    type: string;
    text: string | null;
    ocrText: string | null;
    links: string[];
    emails: string[];
    isForwarded: boolean;
    /** When it was posted: the message time, or the listing's own date, else when it was reported. */
    sentAt: string;
    deletedAt: string | null;
    mediaUrl: string | null;
    /** The listing's own page, for jobs from a website, or the lead's site or profile. */
    url: string | null;
    /** The alert inbox an email job was read from (join with GET /api/instructions inboxes); null otherwise. */
    inboxId: string | null;
  };
}

function hostOf(url: string): string {
  return new URL(url).hostname;
}

const chatPlatform = (jid: string): PolicyPlatform => (isTelegramJid(jid) ? 'telegram' : 'whatsapp');

function toDraftDto(job: JobWithMessage): DraftDto | null {
  if (!job.draftStatus) return null;
  return {
    channel: job.draftChannel,
    to: job.draftTo,
    subject: job.draftSubject,
    text: job.draftText,
    status: job.draftStatus,
    note: job.draftNote,
    version: job.draftVersion,
    updatedAt: job.draftUpdatedAt?.toISOString() ?? null,
    approvedAt: job.draftApprovedAt?.toISOString() ?? null,
    sentAt: job.draftSentAt?.toISOString() ?? null,
    checks: storedChecks(job),
    captures: job.captures.flatMap((capture) => {
      const stage = captureStageSchema.safeParse(capture.stage);
      const fields = storedFieldsSchema.safeParse(capture.fields);
      if (!stage.success) return [];
      return [
        {
          id: capture.id,
          stage: stage.data,
          pageUrl: capture.pageUrl,
          fields: fields.success ? fields.data : [],
          hasScreenshot: capture.fileName !== null,
          draftVersion: capture.draftVersion,
          updatedAt: capture.updatedAt.toISOString(),
        },
      ];
    }),
  };
}

/** Fields read back from the database; anything malformed shows as no fields rather than breaking the job. */
const storedFieldsSchema = z.array(z.object({ label: z.string(), value: z.string() }));

/** The findings saved with the draft; drafts saved before the checks existed are checked when read. */
function storedChecks(job: JobWithMessage): WritingCheck[] {
  const stored = storedWritingChecksSchema.safeParse(job.draftChecks);
  if (stored.success) return stored.data as WritingCheck[];
  return job.draftText ? checkWriting({ text: job.draftText, subject: job.draftSubject, channel: job.draftChannel }) : [];
}

/** The job as the API returns it; `table` holds the general and platform send settings. */
export function toJobDto(job: JobWithMessage, table: SendPolicyTable): JobDto {
  const { message } = job;
  const origin = job.originMessage;
  let post: JobDto['post'];
  let effectiveSendPolicy: SendPolicy;

  if (message) {
    post = {
      messageId: message.id,
      originMessageId: null,
      chatId: message.chat.id,
      source: message.chat.role,
      chatName: message.chat.name,
      platform: chatPlatform(message.chat.jid),
      type: message.type,
      text: message.text,
      ocrText: message.ocrText,
      links: extractLinks(combinedText(message.text, message.ocrText)),
      emails: extractEmails(combinedText(message.text, message.ocrText)),
      isForwarded: message.isForwarded,
      sentAt: message.sentAt.toISOString(),
      deletedAt: message.deletedAt?.toISOString() ?? null,
      mediaUrl: message.mediaStatus === 'downloaded' ? `/api/messages/${message.id}/media` : null,
      url: null,
      inboxId: null,
    };
    effectiveSendPolicy = resolveSendPolicy(table, chatPlatform(message.chat.jid), message.chat.sendPolicy);
  } else {
    const fromChat = origin?.chat;
    const platform: PolicyPlatform = fromChat ? chatPlatform(fromChat.jid) : job.createdBy === 'gateway' ? 'email' : 'web';
    post = {
      messageId: null,
      originMessageId: origin?.id ?? null,
      chatId: fromChat?.id ?? null,
      source: fromChat ? fromChat.role : 'website',
      chatName: fromChat ? fromChat.name : (job.source?.name ?? (job.url ? hostOf(job.url) : null)),
      platform,
      type: 'text',
      text: job.text,
      ocrText: null,
      links: [...new Set([...(job.url ? [job.url] : []), ...extractLinks(job.text)])],
      emails: extractEmails(job.text),
      isForwarded: false,
      sentAt: (job.postedAt ?? job.createdAt).toISOString(),
      deletedAt: null,
      mediaUrl: null,
      url: job.url,
      inboxId: fromChat ? null : job.emailAccountId,
    };
    // A digest lead follows its chat (so C4's setting covers C4's leads); a website job follows its source, and
    // an email job its inbox.
    const own = fromChat ? fromChat.sendPolicy : platform === 'email' ? job.emailAccount?.sendPolicy : job.source?.sendPolicy;
    effectiveSendPolicy = resolveSendPolicy(table, platform, own);
  }

  return {
    id: job.id,
    status: job.status,
    note: job.note,
    extracted: job.extracted,
    duplicateOfId: job.duplicateOfId,
    createdBy: job.createdBy,
    kind: job.kind,
    contact: job.contact,
    sourceId: job.sourceId,
    effectiveSendPolicy,
    draft: toDraftDto(job),
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
    statusChangedAt: job.statusChangedAt?.toISOString() ?? null,
    outcome: job.outcome,
    outcomeAt: job.outcomeAt?.toISOString() ?? null,
    post,
  };
}
