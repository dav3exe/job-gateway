import { SWEEP_HOURS } from '../lib/sweep.js';
import { FILE_KINDS } from '../lib/file-links.js';
import { z } from 'zod';
import { normalizeWebUrl } from '../lib/url.js';
import { messageTypeSchema } from './normalized-event.schema.js';
import { RETENTION_CHOICES } from '../lib/retention-choices.js';

const booleanString = z.enum(['true', 'false']).transform((value) => value === 'true');
export const chatRoleSchema = z.enum(['job_source', 'self']);

/** One or more values, as `platform=whatsapp` or `platform=whatsapp,telegram` (also used for chat types). */
function platformList<T extends string>(values: readonly [T, ...T[]]) {
  return z
    .string()
    .max(100)
    .transform((value) => [...new Set(value.split(',').map((part) => part.trim()).filter(Boolean))])
    .pipe(z.array(z.enum(values)).min(1));
}

/** Which app a chat or message is from. */
export const chatPlatformSchema = platformList(['whatsapp', 'telegram']);

export const idParamSchema = z.object({ id: z.string().min(1).max(64) });

const paginationSchema = {
  cursor: z.string().min(1).max(300).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
};

export const listChatsQuerySchema = z.object({
  /** One or more kinds, as `type=group` or `type=group,channel`. */
  type: platformList(['individual', 'group', 'channel']).optional(),
  /** Unwatched chats whose name suggests jobs (monitored is then ignored). */
  suggested: booleanString.optional(),
  /** created (newest chat first, the default) or recent (newest message first, chats with none last). */
  sort: z.enum(['created', 'recent']).default('created'),
  role: z.enum(['job_source', 'self', 'none']).optional(),
  monitored: booleanString.optional(),
  platform: chatPlatformSchema.optional(),
  /** Part of the chat's name, case-insensitive for ASCII. */
  q: z.string().trim().min(1).max(100).optional(),
  ...paginationSchema,
});
export type ListChatsQuery = z.infer<typeof listChatsQuerySchema>;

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

export const updateChatBodySchema = z
  .strictObject({
    monitored: z.boolean().optional(),
    role: chatRoleSchema.nullable().optional(),
    instructions: instructionsSchema.optional(),
    sendPolicy: sendPolicySchema.nullable().optional(),
  })
  .refine((body) => [body.monitored, body.role, body.instructions, body.sendPolicy].some((value) => value !== undefined), {
    error: 'Send at least one of: monitored, role, instructions, sendPolicy.',
  });
export type UpdateChatBody = z.infer<typeof updateChatBodySchema>;

export const listMessagesQuerySchema = z.object({
  q: z.string().trim().min(1).max(200).optional(),
  chatId: z.string().min(1).max(64).optional(),
  role: chatRoleSchema.optional(),
  platform: chatPlatformSchema.optional(),
  type: messageTypeSchema.optional(),
  forwarded: booleanString.optional(),
  after: z.iso.datetime({ offset: true }).transform((value) => new Date(value)).optional(),
  before: z.iso.datetime({ offset: true }).transform((value) => new Date(value)).optional(),
  ...paginationSchema,
});
export type ListMessagesQuery = z.infer<typeof listMessagesQuerySchema>;

export const searchQuerySchema = z.object({
  q: z.string().trim().min(2).max(300),
  role: chatRoleSchema.optional(),
  /** whatsapp, telegram, web (website jobs) and email (alert-email jobs); one or several. */
  platform: platformList(['whatsapp', 'telegram', 'web', 'email']).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

export const chatMessagesQuerySchema = listMessagesQuerySchema.omit({ chatId: true, role: true });

/** contacted and replied are for opportunities (a lead the owner or agent reached out to). */
export const jobStatusSchema = z.enum(['new', 'shortlisted', 'skipped', 'applied', 'duplicate', 'contacted', 'replied']);
export type JobStatus = z.infer<typeof jobStatusSchema>;
export const OUTREACH_STATUSES: readonly JobStatus[] = ['contacted', 'replied'];

/** Where an outreach or application draft stands. */
export const draftStatusSchema = z.enum(['pending', 'approved', 'changes_requested', 'sent']);

/** job: a post to apply to. opportunity: a lead to reach out to directly (a newly launched project, a team hiring quietly). */
export const jobKindSchema = z.enum(['job', 'opportunity']);

/** Where a job came from: the job group, the owner's other number, or a website an agent searched. */
export const jobSourceSchema = z.enum(['job_source', 'self', 'website']);

export const listJobsQuerySchema = z.object({
  /** Without a status, every job except duplicates is listed. */
  status: jobStatusSchema.optional(),
  source: jobSourceSchema.optional(),
  /** whatsapp | telegram | web: where the job came from. */
  platform: platformList(['whatsapp', 'telegram', 'web', 'email']).optional(),
  /** Jobs from one website source. */
  sourceId: z.string().min(1).max(64).optional(),
  /** Without a kind, jobs and opportunities are both listed. */
  kind: jobKindSchema.optional(),
  /** Jobs whose draft is in this state, for example approved ones waiting to be sent. */
  draft: draftStatusSchema.optional(),
  /** created: newest posts first. decided: most recent status change first (only jobs someone acted on). */
  sort: z.enum(['created', 'decided']).default('created'),
  ...paginationSchema,
});
export type ListJobsQuery = z.infer<typeof listJobsQuerySchema>;

/** An http(s) URL, stored in one normalised spelling. Anything else (javascript:, data:, ...) is rejected. */
const webUrlSchema = z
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
  })
  .refine(
    (body) => [body.status, body.note, body.extracted, body.kind, body.contact].some((value) => value !== undefined),
    { error: 'Send at least one of: status, note, extracted, kind, contact.' },
  );
export type UpdateJobBody = z.infer<typeof updateJobBodySchema>;

const contactSchema = z.string().trim().min(1).max(500);

/**
 * A job or opportunity an agent found: either on a website (url and description), or in a stored
 * chat message (messageId; the message is the post). Repeating the same url or messageId returns
 * the job already stored, updated with any new kind, contact or extracted fields for a message.
 */
export const createJobBodySchema = z
  .strictObject({
    url: webUrlSchema.optional(),
    /** A message from GET /api/messages, in a watched chat. */
    messageId: z.string().min(1).max(64).optional(),
    /**
     * With url: the message this lead was picked out of, when one message holds several leads (a digest).
     * Links the lead to its chat (name, platform, send setting) without using up the message.
     */
    fromMessageId: z.string().min(1).max(64).optional(),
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
  })
  .superRefine((body, ctx) => {
    if ((body.url === undefined) === (body.messageId === undefined)) {
      ctx.addIssue({ code: 'custom', path: ['url'], message: 'Send either url (a website listing) or messageId (a stored message), not both.' });
    }
    if (body.url !== undefined && body.description === undefined) {
      ctx.addIssue({ code: 'custom', path: ['description'], message: 'description is required with url.' });
    }
    if (body.messageId !== undefined && body.sourceId !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['sourceId'], message: 'sourceId is for website listings only.' });
    }
    if (body.fromMessageId !== undefined && body.url === undefined) {
      ctx.addIssue({ code: 'custom', path: ['fromMessageId'], message: 'fromMessageId goes with url; for a whole message use messageId.' });
    }
    if (body.fromMessageId !== undefined && body.sourceId !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['sourceId'], message: 'Send sourceId (a website) or fromMessageId (a chat message), not both.' });
    }
  });
export type CreateJobBody = z.infer<typeof createJobBodySchema>;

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

/** Platforms that can carry standing instructions: the two chat apps, websites and job alert emails. */
export const instructionPlatformSchema = z.enum(['whatsapp', 'telegram', 'web', 'email']);
export type InstructionPlatform = z.infer<typeof instructionPlatformSchema>;

/** "general" holds the owner's instructions for everything; the agent reads it first. */
export const instructionTargetSchema = z.enum(['general', 'whatsapp', 'telegram', 'web', 'email']);
export type InstructionTarget = z.infer<typeof instructionTargetSchema>;

export const platformParamSchema = z.object({ platform: instructionTargetSchema });

/** sendPolicy is left as it is when omitted; null clears it. */
export const updatePlatformInstructionsBodySchema = z.strictObject({
  instructions: instructionsSchema,
  sendPolicy: sendPolicySchema.nullable().optional(),
});

const dictatedText = z.string().trim().min(1, { error: 'Send the text.' }).max(10_000, { error: 'Keep the text under 10,000 characters.' });

/** The owner's raw dictated text, for the agent to tidy; the same limit as instructions. */
export const createDictationBodySchema = z.strictObject({
  text: dictatedText,
  subject: z.string().trim().max(200).optional(),
});

/** The agent's tidied version of a dictation. */
export const completeDictationBodySchema = z.strictObject({ text: dictatedText });

export const dictationParamSchema = z.object({ id: z.uuid({ error: 'Not a dictation id.' }) });

/** An agent reports that it searched a source, with what it found or why it could not. */
export const sourceCheckBodySchema = z.strictObject({
  note: z.string().trim().min(1).max(1000),
  /** True when the site could not be swept without the owner (needs a login, blocked); the dashboard asks them. */
  needsOwner: z.boolean().optional(),
});

/** Destructive calls need an explicit confirmation so an agent cannot trigger them by accident. */
export const purgeQuerySchema = z.object({
  confirm: z.literal('true', { error: 'Add ?confirm=true to delete stored messages.' }),
});
/** WhatsApp or Telegram, for pausing and resuming. */
export const chatAppParamSchema = z.object({ app: z.enum(['whatsapp', 'telegram']) });

export const logoutBodySchema = z.strictObject({
  confirm: z.literal('LOGOUT', { error: 'Send { "confirm": "LOGOUT" } to unlink the device.' }),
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

/** An email address, trimmed and lower-cased, so the same inbox or sender is never stored twice. */
const emailAddressSchema = z.string().trim().toLowerCase().pipe(z.email({ error: 'Enter an email address.' }).max(254));

/** Alert senders to read in an inbox: at least one, no repeats. */
const sendersSchema = z
  .array(emailAddressSchema)
  .min(1, { error: 'Add at least one sender.' })
  .max(30, { error: 'Keep it to 30 senders or fewer.' })
  .transform((senders) => [...new Set(senders)]);

/** The mail server's host name, like imap.gmail.com. */
const imapHostSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1)
  .max(253)
  .regex(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/, { error: 'Enter a mail server name, like imap.gmail.com.' });

/**
 * An app password, never the account's normal password. Google shows app passwords as four groups of
 * four letters; the spaces are not part of it, so they are dropped, whatever kind they are when pasted
 * (plain, non-breaking, doubled, a line break, around the ends). Other passwords are kept as typed.
 */
const appPasswordSchema = z
  .string()
  .min(1, { error: 'Paste the app password.' })
  .max(200)
  .transform((value) => (/^\s*[a-z]{4}(?:\s*[a-z]{4}){3}\s*$/i.test(value) ? value.replace(/\s+/g, '') : value));

/**
 * Owner only. Senders default to EMAIL_ALERT_SENDERS when left out. Host and port may be left out for an
 * address whose server the gateway knows (src/lib/mail-servers.ts); any other address must give the host.
 */
export const createEmailAccountBodySchema = z.strictObject({
  address: emailAddressSchema,
  password: appPasswordSchema,
  host: imapHostSchema.optional(),
  port: z.number().int().min(1).max(65_535).optional(),
  senders: sendersSchema.optional(),
  enabled: z.boolean().optional(),
});
export type CreateEmailAccountBody = z.infer<typeof createEmailAccountBodySchema>;

/** Owner only. The address cannot change (the read position belongs to that mailbox): remove and add instead. */
export const updateEmailAccountBodySchema = z
  .strictObject({
    password: appPasswordSchema.optional(),
    host: imapHostSchema.optional(),
    port: z.number().int().min(1).max(65_535).optional(),
    senders: sendersSchema.optional(),
    enabled: z.boolean().optional(),
    instructions: instructionsSchema.optional(),
    sendPolicy: sendPolicySchema.nullable().optional(),
  })
  .refine(
    (body) =>
      [body.password, body.host, body.port, body.senders, body.enabled, body.instructions, body.sendPolicy].some((value) => value !== undefined),
    { error: 'Nothing to change.' },
  );
export type UpdateEmailAccountBody = z.infer<typeof updateEmailAccountBodySchema>;

/** A browser asking to pair with this gateway (hosted dashboard). */
export const startPairingBodySchema = z.strictObject({
  /** How the browser describes itself, for example "Chrome on Windows". */
  name: z.string().trim().min(1).max(60),
});

export const confirmPairingBodySchema = z.strictObject({
  pairingId: z.uuid(),
  code: z.string().regex(/^\d{6}$/, { error: 'The code is 6 digits.' }),
});

/** PUT /api/account-link: the website's signed note (three base64url parts). */
export const accountLinkBodySchema = z.strictObject({
  token: z.string().max(2_000).regex(/^[\w-]+\.[\w-]+\.[\w-]+$/, { error: 'Not an account link.' }),
});

/** POST /api/file-links: short-lived links for files a browser shows in <img> or <audio>. */
export const createFileLinksBodySchema = z.strictObject({
  files: z
    .array(z.strictObject({ kind: z.enum(FILE_KINDS), id: z.string().min(1).max(64) }))
    .min(1)
    .max(200),
});

/** How long messages are kept: one of the windows the dashboard offers (0 never deletes). */
const retentionDaysSchema = z
  .number()
  .int()
  .refine((days) => (RETENTION_CHOICES as readonly number[]).includes(days), {
    error: `days must be one of ${RETENTION_CHOICES.join(', ')} (0 never deletes messages).`,
  });

/** Digits only, so an empty ?days= is refused instead of read as 0 (never delete). */
export const retentionPreviewQuerySchema = z.strictObject({
  days: z.string().regex(/^\d{1,4}$/, { error: 'days must be a whole number.' }).transform(Number).pipe(retentionDaysSchema),
});

export const retentionBodySchema = z.strictObject({ days: retentionDaysSchema });
