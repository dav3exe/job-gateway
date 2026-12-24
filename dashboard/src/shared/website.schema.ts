// Copied from src/schemas/website.schema.ts by scripts/copy-shared.mjs. Edit it there.
import { z } from 'zod';
import { SWEEP_HOURS } from './sweep';
import { normalizeWebUrl } from './url';

/**
 * What the API accepts for website jobs, their drafts and form captures, and job sites. The hosted site uses the
 * same file (copied by dashboard/scripts/copy-shared.mjs), so a job is checked the same way on both sides.
 */

export const booleanString = z.enum(['true', 'false']).transform((value) => value === 'true');
/** One or more values, as `platform=whatsapp` or `platform=whatsapp,telegram` (also used for chat types). */
export function platformList<T extends string>(values: readonly [T, ...T[]]) {
  return z
    .string()
    .max(100)
    .transform((value) => [...new Set(value.split(',').map((part) => part.trim()).filter(Boolean))])
    .pipe(z.array(z.enum(values)).min(1));
}

export const idParamSchema = z.object({ id: z.string().min(1).max(64) });

export const paginationSchema = {
  cursor: z.string().min(1).max(300).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
};

/**
 * Free-text instructions for the agent, in the owner's words. Trimmed; null or "" clears them.
 * Only the owner key may set them (chats are owner-only already; sources and platforms check it).
 */
export const instructionsSchema = z
  .string()
  .trim()
  .max(10_000, { error: 'Keep instructions under 10,000 characters.' })
  .nullable()
  .transform((value) => value || null);

/**
 * Whether the agent may send applications and messages itself (send) or must draft them for the owner
 * to approve (draft). Null clears it, so the level above applies: chat or site, then platform, then
 * general, then draft. Owner key only.
 */
export const sendPolicySchema = z.enum(['draft', 'send']);
export type SendPolicy = z.infer<typeof sendPolicySchema>;

/** contacted and replied are for opportunities (a lead the owner or agent reached out to). */
export const jobStatusSchema = z.enum(['new', 'shortlisted', 'skipped', 'applied', 'duplicate', 'contacted', 'replied']);
export type JobStatus = z.infer<typeof jobStatusSchema>;
export const OUTREACH_STATUSES: readonly JobStatus[] = ['contacted', 'replied'];

/** contacted and replied describe reaching out to a lead, so only opportunities may have them. Why a status does not fit a kind, or null. */
export function statusKindProblem(status: string, kind: string): string | null {
  return (OUTREACH_STATUSES as readonly string[]).includes(status) && kind !== 'opportunity'
    ? `Status "${status}" is for opportunities. Set kind to "opportunity" first, or use applied for a job.`
    : null;
}

/**
 * How an application or outreach went, once the owner heard. No reply is never recorded: it is worked out from the
 * dates.
 */
export const jobOutcomeSchema = z.enum(['replied', 'interview', 'offer', 'not_selected']);

/** PUT /api/jobs/:id/outcome. null takes it back. at: when the owner heard, if not just now. */
export const setOutcomeBodySchema = z.strictObject({
  outcome: jobOutcomeSchema.nullable(),
  at: z.iso
    .datetime({ offset: true })
    .transform((value) => new Date(value))
    .refine((date) => date.getTime() <= Date.now(), { error: 'at cannot be in the future.' })
    .optional(),
});
export type SetOutcomeBody = z.infer<typeof setOutcomeBodySchema>;
export type JobOutcome = z.infer<typeof jobOutcomeSchema>;

/** Only something that was sent can be answered. */
export const ANSWERABLE_STATUSES: readonly string[] = ['applied', 'contacted', 'replied'];
/** Going back to one of these means the application was never made, so an outcome recorded for it goes too. */
export const BEFORE_APPLYING: readonly string[] = ['new', 'shortlisted'];

/** Where an outreach or application draft stands. */
export const draftStatusSchema = z.enum(['pending', 'approved', 'changes_requested', 'sent']);

/** job: a post to apply to. opportunity: a lead to reach out to directly (a newly launched project, a team hiring quietly). */
export const jobKindSchema = z.enum(['job', 'opportunity']);

/** An http(s) URL, stored in one normalised spelling. Anything else (javascript:, data:, ...) is rejected. */
export const webUrlSchema = z
  .string()
  .trim()
  .max(2000)
  .transform((value, ctx) => {
    const normalized = normalizeWebUrl(value);
    if (!normalized) {
      ctx.addIssue({ code: 'custom', message: 'Must be an http or https web address.' });
      return z.NEVER;
    }
    return normalized;
  });

const extractedValue = z.union([
  z.string().max(2000),
  z.number(),
  z.boolean(),
  z.null(),
  z.array(z.string().max(500)).max(50),
]);

export const updateJobBodySchema = z
  .strictObject({
    // "duplicate" is set by the gateway only.
    status: jobStatusSchema.exclude(['duplicate']).optional(),
    note: z.string().trim().max(2000).nullable().optional(),
    extracted: z
      .record(z.string().min(1).max(60), extractedValue)
      .refine((value) => Object.keys(value).length <= 40, { error: 'extracted can have at most 40 fields.' })
      .nullable()
      .optional(),
    kind: jobKindSchema.optional(),
    contact: z.string().trim().min(1).max(500).nullable().optional(),
    /** Change it only if the status is still this one (409 otherwise), so two agents cannot both claim a job, nor undo a later decision. */
    ifStatus: jobStatusSchema.optional(),
  })
  .refine(
    (body) => [body.status, body.note, body.extracted, body.kind, body.contact].some((value) => value !== undefined),
    { error: 'Send at least one of: status, note, extracted, kind, contact.' },
  );
export type UpdateJobBody = z.infer<typeof updateJobBodySchema>;

export const contactSchema = z.string().trim().min(1).max(500);

/** What a report of a job says about it, besides where it was found. */
export const listingFields = {
  title: z.string().trim().min(2).max(200),
  company: z.string().trim().min(1).max(200).optional(),
  location: z.string().trim().min(1).max(200).optional(),
  /** The listing text as shown on the site (requirements, how to apply, salary, ...). Required with url. */
  description: z.string().trim().min(20).max(20_000).optional(),
  postedAt: z.iso.datetime({ offset: true }).transform((value) => new Date(value)).optional(),
  sourceId: z.string().min(1).max(64).optional(),
  // No default here: re-reporting a stored message without a kind must not turn an opportunity back into a job.
  kind: jobKindSchema.optional(),
  /** For an opportunity: who to reach (X handle, email, site). */
  contact: contactSchema.optional(),
  // An agent may report a job it already acted on. "duplicate" is set by the gateway only.
  status: jobStatusSchema.exclude(['duplicate']).default('new'),
  note: z.string().trim().max(2000).optional(),
  extracted: updateJobBodySchema.shape.extracted.unwrap().unwrap().optional(),
};

export const listSourcesQuerySchema = z.object({
  enabled: booleanString.optional(),
  ...paginationSchema,
});
export type ListSourcesQuery = z.infer<typeof listSourcesQuerySchema>;

export const createSourceBodySchema = z.strictObject({
  url: webUrlSchema,
  /** Defaults to the site's host name. */
  name: z.string().trim().min(1).max(100).optional(),
  searchFor: z.string().trim().max(1000).optional(),
});
export type CreateSourceBody = z.infer<typeof createSourceBodySchema>;

export const updateSourceBodySchema = z
  .strictObject({
    name: z.string().trim().min(1).max(100).optional(),
    searchFor: z.string().trim().max(1000).nullable().optional(),
    enabled: z.boolean().optional(),
    /** Owner key only. */
    instructions: instructionsSchema.optional(),
    /** Owner key only. */
    sendPolicy: sendPolicySchema.nullable().optional(),
    /** Owner key only: hours between sweeps, one of SWEEP_HOURS. */
    sweepEveryHours: z
      .number()
      .int()
      .refine((hours) => (SWEEP_HOURS as readonly number[]).includes(hours), { error: `Pick one of ${SWEEP_HOURS.join(', ')} hours.` })
      .optional(),
  })
  .refine(
    (body) => [body.name, body.searchFor, body.enabled, body.instructions, body.sendPolicy, body.sweepEveryHours].some((value) => value !== undefined),
    { error: 'Send at least one of: name, searchFor, enabled, instructions, sendPolicy, sweepEveryHours.' },
  );
export type UpdateSourceBody = z.infer<typeof updateSourceBodySchema>;

/** An agent reports that it searched a source, with what it found or why it could not. */
export const sourceCheckBodySchema = z.strictObject({
  note: z.string().trim().min(1).max(1000),
  /** True when the site could not be swept without the owner (needs a login, blocked); the dashboard asks them. */
  needsOwner: z.boolean().optional(),
});

/** GET /api/jobs/summary: counts for one kind, or all jobs. */
export const summaryQuerySchema = z.object({
  kind: jobKindSchema.optional(),
  /** Also count what changed after this time (ISO 8601): jobs found, and jobs decided by their current status. */
  since: z.iso.datetime({ offset: true }).transform((value) => new Date(value)).optional(),
});

/** email | x | linkedin | telegram | whatsapp | form (an application form) | other */
export const draftChannelSchema = z.enum(['email', 'x', 'linkedin', 'telegram', 'whatsapp', 'form', 'other']);

const draftText = z.string().trim().min(1, { error: 'Send the message text.' }).max(10_000, { error: 'Keep the message under 10,000 characters.' });

/**
 * The agent (or owner) saves the outreach or application message for a job. "pending" waits for the
 * owner's approval; "sent" records a message already sent (where the send setting is send). Saving
 * again replaces the draft and resets it to the status sent, so an old approval never covers new text.
 */
export const saveDraftBodySchema = z.strictObject({
  channel: draftChannelSchema,
  to: z.string().trim().min(1).max(500),
  subject: z.string().trim().min(1).max(300).optional(),
  text: draftText,
  status: z.enum(['pending', 'sent']).default('pending'),
  /** The draft.version this replaces (0 when the job had no draft): refused with 409 if the draft changed since. */
  version: z.number().int().min(0).optional(),
});
export type SaveDraftBody = z.infer<typeof saveDraftBodySchema>;

/** Text to check before sending it (agents whose send setting is "send" check here first; nothing is saved). */
export const checkWritingBodySchema = z.strictObject({
  channel: draftChannelSchema,
  subject: z.string().trim().min(1).max(300).optional(),
  text: draftText,
});

/** The owner approves the version they saw, optionally with their own edits, which become the text to send. */
export const approveDraftBodySchema = z.strictObject({
  version: z.number().int().min(1),
  text: draftText.optional(),
  subject: z.string().trim().min(1).max(300).nullable().optional(),
});
export type ApproveDraftBody = z.infer<typeof approveDraftBodySchema>;

/** The owner sends a draft back with what to change. */
export const requestDraftChangesBodySchema = z.strictObject({
  version: z.number().int().min(1),
  note: z.string().trim().min(1, { error: 'Say what to change.' }).max(2000),
});

/** The agent marks the approved version as sent, once it has sent exactly that text. */
export const markDraftSentBodySchema = z.strictObject({ version: z.number().int().min(1) });

/** before_submit: the form filled in, not sent yet. after_submit: the page saying it went through. */
export const captureStageSchema = z.enum(['before_submit', 'after_submit']);
export type CaptureStage = z.infer<typeof captureStageSchema>;

/** One field the agent filled in a website application form, as labelled on the page; a file upload's value is the file's name. */
export const captureFieldSchema = z.strictObject({
  label: z.string().trim().min(1, { error: 'Give each field its label.' }).max(200),
  value: z.string().trim().max(5000, { error: 'Keep each value under 5,000 characters.' }),
});
export type CaptureField = z.infer<typeof captureFieldSchema>;

/** What the agent entered in a website application form, for the draft version it read. */
export const captureBodySchema = z.strictObject({
  version: z.number().int().min(1),
  stage: captureStageSchema,
  pageUrl: webUrlSchema,
  fields: z.array(captureFieldSchema).max(100, { error: 'Send at most 100 fields.' }),
});
export type CaptureBody = z.infer<typeof captureBodySchema>;

export const captureStageParamSchema = z.object({ id: z.string().min(1).max(64), stage: captureStageSchema });

/** The draft version the screenshot is for, in the query (the body is the image). Digits only, so "" is refused. */
export const captureScreenshotQuerySchema = z.object({
  version: z.string().regex(/^\d{1,9}$/, { error: 'Send ?version= with the draft version.' }).transform(Number).pipe(z.number().int().min(1)),
});
