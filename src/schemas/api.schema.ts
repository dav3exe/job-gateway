import { FILE_KINDS } from '../lib/file-links.js';
import { z } from 'zod';
import { messageTypeSchema } from './normalized-event.schema.js';
import { RETENTION_CHOICES } from '../lib/retention-choices.js';
import {
  booleanString,
  listingFields,
  draftStatusSchema,
  instructionsSchema,
  jobKindSchema,
  jobStatusSchema,
  paginationSchema,
  platformList,
  sendPolicySchema,
  sourceCheckBodySchema,
  updateSourceBodySchema,
  webUrlSchema,
} from './website.schema.js';

export * from './website.schema.js';

export const chatRoleSchema = z.enum(['job_source', 'self']);

/** Which app a chat or message is from. */
export const chatPlatformSchema = platformList(['whatsapp', 'telegram']);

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
    ...listingFields,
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

/**
 * How an application or outreach went, once the owner heard. No reply is never recorded: it is worked out from the
 * dates. Kept here and not with the shared website schemas, since the hosted site does not take outcomes yet.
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

const emailText = z.string().trim().toLowerCase().max(320).pipe(z.email({ error: 'Send an email address, like name@example.com.' }));

/** PUT /api/jobs/:id/reply-clues: leave out what stays as it is; null or an empty list clears it. */
export const setReplyCluesBodySchema = z
  .strictObject({
    appliedWith: emailText.nullable().optional(),
    /** Email addresses, the company's web domains, or other names it goes by. */
    replyClues: z.array(z.string().trim().min(3, { error: 'A clue needs at least 3 characters.' }).max(200)).max(10, { error: 'Send at most 10 clues.' }).optional(),
  })
  .refine((body) => body.appliedWith !== undefined || body.replyClues !== undefined, { error: 'Nothing to change.' });
export type SetReplyCluesBody = z.infer<typeof setReplyCluesBodySchema>;

/** POST /api/replies/:id/report: what an email means. An outcome needs the job it is about. */
const noOutcome = <T extends string>(result: T) => z.strictObject({ result: z.literal(result), jobId: z.string().min(1).max(64).optional() });
export const reportReplyBodySchema = z.union([
  z.strictObject({ result: jobOutcomeSchema, jobId: z.string().min(1).max(64) }),
  noOutcome('receipt'),
  noOutcome('not_related'),
  noOutcome('unsure'),
], { error: 'Send result (replied, interview, offer, not_selected, receipt, not_related or unsure), and jobId with the first four.' });
export type ReportReplyBody = z.infer<typeof reportReplyBodySchema>;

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

/** Destructive calls need an explicit confirmation so an agent cannot trigger them by accident. */
export const purgeQuerySchema = z.object({
  confirm: z.literal('true', { error: 'Add ?confirm=true to delete stored messages.' }),
});
/** WhatsApp or Telegram, for pausing and resuming. */
export const chatAppParamSchema = z.object({ app: z.enum(['whatsapp', 'telegram']) });

export const logoutBodySchema = z.strictObject({
  confirm: z.literal('LOGOUT', { error: 'Send { "confirm": "LOGOUT" } to unlink the device.' }),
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
  checkReplies: z.boolean().optional(),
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
    checkReplies: z.boolean().optional(),
    instructions: instructionsSchema.optional(),
    sendPolicy: sendPolicySchema.nullable().optional(),
  })
  .refine(
    (body) =>
      [body.password, body.host, body.port, body.senders, body.enabled, body.checkReplies, body.instructions, body.sendPolicy].some((value) => value !== undefined),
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

/** PUT /api/website-sync: the website's key for the copy of website jobs. */
export const websiteSyncBodySchema = z.strictObject({
  key: z.string().regex(/^jgs_[\w-]{86}$/, { error: 'Not a sync key.' }),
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

/** Listings the gateway read from job sites' feeds (W1). "new" by default: the ones waiting for the agent. */
export const listListingsQuerySchema = z.object({
  state: z.enum(['new', 'reported', 'dismissed']).default('new'),
  sourceId: z.string().min(1).max(64).optional(),
  cursor: z.string().min(1).max(300).optional(),
  /** Default 20 rows; with brief, default and most 100. */
  limit: z.coerce.number().int().min(1).max(100).optional(),
  /** true: rows without the description text, to skim titles and details cheaply. */
  brief: booleanString.default(false),
})
  .refine((query) => query.brief || (query.limit ?? 20) <= 50, { error: 'limit is at most 50, or 100 with brief=true.', path: ['limit'] })
  .transform((query) => ({ ...query, limit: query.limit ?? (query.brief ? 100 : 20) }));
export type ListListingsQuery = z.infer<typeof listListingsQuerySchema>;

/** Making a job from a listing: its address, title and text come from the listing; the agent adds its judgement. */
export const reportListingBodySchema = z.strictObject({
  status: listingFields.status,
  note: listingFields.note,
  extracted: listingFields.extracted,
});
export type ReportListingBody = z.infer<typeof reportListingBodySchema>;

export const dismissListingsBodySchema = z.strictObject({
  ids: z.array(z.string().min(1).max(64)).min(1).max(100, { error: 'Dismiss at most 100 listings at once.' }),
});
export type DismissListingsBody = z.infer<typeof dismissListingsBodySchema>;

/** Up to 200 listing addresses from one list page or sweep, each at most 1000 characters. */
const listingUrls = z.array(z.string().trim().min(1).max(1000)).min(1).max(200, { error: 'Send at most 200 addresses at once.' });

/**
 * report_source_check on the gateway: the shared check (note, needsOwner) plus what makes the next sweep cheaper
 * (W1-3). The shared schema stays as it is: the hosted server's copy of a check carries only note and needsOwner.
 */
export const gatewaySourceCheckBodySchema = sourceCheckBodySchema.extend({
  /** How you searched the site (search address, filters, pages), for next time; null or "" clears it. */
  route: z.string().trim().max(1000).nullable().optional(),
  /** Listings you looked at and passed over, so check_listing_urls does not offer them again. */
  passedOver: z
    .array(z.strictObject({ url: z.string().trim().min(1).max(1000), title: z.string().trim().min(1).max(200).optional() }))
    .max(200, { error: 'Send at most 200 passed-over listings at once.' })
    .optional(),
});
export type GatewaySourceCheckBody = z.infer<typeof gatewaySourceCheckBodySchema>;

/**
 * PATCH /api/sources/:id on the gateway: the shared fields plus the owner's choice of who reads the site (W1-4).
 * The shared schema stays as it is, because the hosted server has no gateway to help.
 */
export const gatewayUpdateSourceBodySchema = z
  .strictObject({
    ...updateSourceBodySchema.shape,
    /** Owner key only. false is "Your agent only": the gateway never opens the site and gives no help with it. */
    gatewayHelp: z.boolean().optional(),
  })
  .refine((body) => [body.name, body.searchFor, body.enabled, body.instructions, body.sendPolicy, body.sweepEveryHours, body.gatewayHelp].some((value) => value !== undefined), {
    error: 'Send at least one of: name, searchFor, enabled, instructions, sendPolicy, sweepEveryHours, gatewayHelp.',
  });
export type GatewayUpdateSourceBody = z.infer<typeof gatewayUpdateSourceBodySchema>;

/** check_listing_urls: the addresses seen on a site this sweep. */
export const checkListingUrlsBodySchema = z.strictObject({ urls: listingUrls });

/** read_page: one page of the source's own site. */
export const readPageQuerySchema = z.object({ url: z.string().trim().min(1).max(2000) });
