import { z } from 'zod';
import { jobOutcomeSchema, jobStatusSchema, type JobOutcome } from '@/shared/website.schema';

/** Mirrors the gateway API's response shapes (src/services/*.service.ts DTOs), field names unchanged. */

/** The job status and outcome are the gateway's own (@/shared/website.schema). */
export { jobOutcomeSchema, jobStatusSchema, type JobOutcome, type JobStatus } from '@/shared/website.schema';
export const settableStatusSchema = z.enum(['new', 'shortlisted', 'skipped', 'applied', 'contacted', 'replied']);
export type SettableStatus = z.infer<typeof settableStatusSchema>;
export const sourceSchema = z.enum(['job_source', 'self', 'website']);

export { SWEEP_HOURS } from '@/shared/sweep';
export const sweepStateSchema = z.enum(['paused', 'needs_you', 'never', 'due', 'overdue', 'scheduled']);
export type SweepState = z.infer<typeof sweepStateSchema>;
/** Mirrors the gateway's SweepInfo. */
export const sweepSchema = z
  .object({ state: sweepStateSchema, everyHours: z.number(), nextDueAt: z.string().nullable(), overdueMinutes: z.number() })
  .catch({ state: 'scheduled', everyHours: 6, nextDueAt: null, overdueMinutes: 0 });
export type Sweep = z.infer<typeof sweepSchema>;
/** Counts per sweep state, for the nav badge and the summaries. attention = overdue + never + needs_you. */
export const sweepSummarySchema = z.object({
  total: z.number(),
  watched: z.number(),
  attention: z.number(),
  overdue: z.number(),
  never: z.number(),
  needs_you: z.number(),
  due: z.number(),
  paused: z.number(),
  scheduled: z.number(),
});

/** One setup step; mirrors the gateway's OnboardingStep. */
export const onboardingStepSchema = z.object({
  id: z.enum(['whatsapp', 'chats', 'inboxes', 'sites', 'instructions', 'agent', 'profile']),
  state: z.enum(['done', 'needs_you', 'waiting', 'optional']),
  required: z.boolean(),
  detail: z.string(),
});
export type OnboardingStep = z.infer<typeof onboardingStepSchema>;
/** Where setup stands; mirrors the gateway's OnboardingStatus. */
export const onboardingSchema = z.object({
  steps: z.array(onboardingStepSchema),
  done: z.number(),
  required: z.number(),
  firstJob: z.boolean(),
  complete: z.boolean(),
  quietChats: z.array(z.object({ id: z.string(), name: z.string() })),
});
export type Onboarding = z.infer<typeof onboardingSchema>;
/** The WhatsApp QR code waiting to be scanned (SVG), or null once linked. */
export const linkCodeSchema = z.object({ status: z.string(), svg: z.string().nullable(), issuedAt: z.string().nullable() });
export type LinkCode = z.infer<typeof linkCodeSchema>;
export type Source = z.infer<typeof sourceSchema>;

export const chatAppSchema = z.enum(['whatsapp', 'telegram']);
export type ChatApp = z.infer<typeof chatAppSchema>;

/** What the gateway says after a pause or resume. */
export const chatAppResultSchema = z.object({ app: chatAppSchema, status: z.string(), pausedAt: z.string().nullable() });

export const healthSchema = z.object({
  status: z.literal('ok'),
  /** The gateway's own id (older gateways do not send it). */
  gatewayId: z.string().nullish(),
  whatsapp: z.string(),
  /** off | open | paused (older gateways do not send it) */
  telegram: z.string().catch('off'),
  /** When the owner paused WhatsApp or Telegram on the Sources page, else null (older gateways do not send it). */
  pausedAt: z
    .object({ whatsapp: z.string().nullable(), telegram: z.string().nullable() })
    .catch({ whatsapp: null, telegram: null }),
  /** Chats being watched on each app. */
  watching: z.object({ whatsapp: z.number(), telegram: z.number() }).catch({ whatsapp: 0, telegram: 0 }),
  /** Across the inboxes that are on: how many, how many failed their last check, and the first failure. */
  emailAlerts: z
    .object({
      enabled: z.boolean(),
      lastCheckedAt: z.string().nullable(),
      lastError: z.string().nullable(),
      inboxes: z.number().catch(0),
      failing: z.number().catch(0),
    })
    .catch({ enabled: false, lastCheckedAt: null, lastError: null, inboxes: 0, failing: 0 }),
  lastMessageReceivedAt: z.string().nullable(),
  /**
   * Open event streams (an agent's watcher, npm run agent:wait, holds one while it waits for work), and
   * whether an agent is working now: it made a call in the last 90 s (older gateways do not send it).
   */
  agents: z
    .object({
      listening: z.number(),
      agentKey: z.number(),
      since: z.string().nullable(),
      lastLeftAt: z.string().nullable(),
      working: z.boolean().catch(false),
      lastActivityAt: z.string().nullable().catch(null),
    })
    .catch({ listening: 0, agentKey: 0, since: null, lastLeftAt: null, working: false, lastActivityAt: null }),
});
export type Health = z.infer<typeof healthSchema>;

export const summarySchema = z.object({
  new: z.number(),
  shortlisted: z.number(),
  skipped: z.number(),
  applied: z.number(),
  duplicate: z.number(),
  contacted: z.number().catch(0),
  replied: z.number().catch(0),
  /** Drafts waiting for you, and approved ones the agent has not sent yet. */
  drafts: z.object({ pending: z.number(), approved: z.number() }).catch({ pending: 0, approved: 0 }),
  /** Only when asked with since: jobs found after that time (no duplicates), and jobs decided after it by their status now. */
  since: z
    .object({ at: z.string(), created: z.number(), decided: z.object({ shortlisted: z.number(), applied: z.number(), skipped: z.number() }) })
    .optional()
    .catch(undefined),
});
export type Summary = z.infer<typeof summarySchema>;

export const capabilitiesSchema = z.record(z.string(), z.object({ status: z.string(), note: z.string() }));

/** One finding of the gateway's writing checks on a draft. */
export const draftCheckSchema = z.object({
  rule: z.string(),
  /** must_fix stops approval; worth_a_look is for you to judge. */
  level: z.enum(['must_fix', 'worth_a_look']),
  quote: z.string(),
  hint: z.string(),
});
export type DraftCheck = z.infer<typeof draftCheckSchema>;

/** What the agent entered in a website application form; mirrors the gateway's CaptureDto. */
export const draftCaptureSchema = z.object({
  /** For the screenshot's file link (kind application-capture). */
  id: z.string(),
  /** before_submit: the filled form; after_submit: the page after sending. */
  stage: z.enum(['before_submit', 'after_submit']),
  pageUrl: z.string(),
  fields: z.array(z.object({ label: z.string(), value: z.string() })),
  hasScreenshot: z.boolean(),
  draftVersion: z.number(),
  updatedAt: z.string(),
});
export type DraftCapture = z.infer<typeof draftCaptureSchema>;

/** The outreach or application message for a job; mirrors the gateway's DraftDto. */
export const draftSchema = z.object({
  channel: z.string().nullable(),
  to: z.string().nullable(),
  subject: z.string().nullable(),
  text: z.string().nullable(),
  /** pending (waiting for you) | approved | changes_requested | sent */
  status: z.enum(['pending', 'approved', 'changes_requested', 'sent']),
  note: z.string().nullable(),
  version: z.number(),
  updatedAt: z.string().nullable(),
  approvedAt: z.string().nullable(),
  sentAt: z.string().nullable(),
  /** Empty from a gateway older than the writing checks. */
  checks: z.array(draftCheckSchema).catch([]).default([]),
  /** Empty from a gateway older than form captures. */
  captures: z.array(draftCaptureSchema).catch([]).default([]),
});
export type Draft = z.infer<typeof draftSchema>;

export const jobSchema = z.object({
  id: z.string(),
  status: jobStatusSchema,
  note: z.string().nullable(),
  extracted: z.record(z.string(), z.unknown()).nullable(),
  duplicateOfId: z.string().nullable(),
  /** gateway (found in a chat) | agent | owner */
  createdBy: z.string(),
  /** job (apply to it) | opportunity (a lead to reach out to directly). Older gateways do not send it. */
  kind: z.enum(['job', 'opportunity']).catch('job'),
  /** For an opportunity: who to reach (X handle, email, site). */
  contact: z.string().nullable().catch(null),
  sourceId: z.string().nullable(),
  /** Whether the agent may send its message itself or drafts it for you. */
  effectiveSendPolicy: z.enum(['draft', 'send']).catch('draft'),
  draft: draftSchema.nullable().catch(null),
  createdAt: z.string(),
  updatedAt: z.string(),
  statusChangedAt: z.string().nullable(),
  /** null: no answer yet. Missing from a gateway older than outcomes. */
  outcome: jobOutcomeSchema.nullish().catch(undefined),
  outcomeAt: z.string().nullish(),
  post: z.object({
    /** null for jobs an agent reported from a website. */
    messageId: z.string().nullable(),
    /** For a lead picked out of one line of a digest: that message. */
    originMessageId: z.string().nullish(),
    source: z.string().nullable(),
    chatName: z.string().nullish(),
    /** whatsapp | telegram | web | email. Older gateways do not send it (their jobs are all WhatsApp); a value this
     * dashboard does not know yet shows as "other", not as WhatsApp. */
    platform: z.enum(['whatsapp', 'telegram', 'web', 'email', 'other']).catch(({ input }) => (input === undefined ? 'whatsapp' : 'other')),
    type: z.string(),
    text: z.string().nullable(),
    ocrText: z.string().nullable(),
    links: z.array(z.string()),
    emails: z.array(z.string()),
    isForwarded: z.boolean(),
    sentAt: z.string(),
    deletedAt: z.string().nullable(),
    mediaUrl: z.string().nullable(),
    /** The listing's own page, for jobs from a website. */
    url: z.string().nullable(),
  }),
});
export type Job = z.infer<typeof jobSchema>;
/** GET /api/jobs: a job this dashboard cannot read (say, a status from a newer gateway) is left out, not the whole page. */
export const jobPageSchema = z.object({
  items: z.array(z.unknown()).transform((items) =>
    items.flatMap((item) => {
      const job = jobSchema.safeParse(item);
      return job.success ? [job.data] : [];
    }),
  ),
  nextCursor: z.string().nullable(),
});

/** One step in a job's life; mirrors the gateway's JobEventDto. */
export const jobEventSchema = z.object({
  type: z.enum(['found', 'status', 'outcome']),
  from: z.string().nullable(),
  to: z.string().nullable(),
  /** owner | agent | gateway, or null when nobody knows. */
  by: z.string().nullable(),
  at: z.string(),
  /** Worked out later from the job's state, so steps before it may be missing. */
  backfilled: z.boolean(),
  /** The company's email the agent read this in (older gateways do not send it). */
  email: z.object({ from: z.string().nullable(), subject: z.string().nullable(), receivedAt: z.string() }).nullable().optional().catch(undefined),
  /** An employer's email told the agent; sent by our server, which never holds the email itself. */
  fromEmail: z.boolean().optional(),
});
export type JobEvent = z.infer<typeof jobEventSchema>;
export const jobHistorySchema = z.object({ items: z.array(jobEventSchema) });

export const jobSiteSchema = z.object({
  id: z.string(),
  kind: z.string(),
  name: z.string(),
  url: z.string(),
  searchFor: z.string().nullable(),
  /** How the agent should treat this site, in your words. */
  instructions: z.string().nullable().catch(null),
  /** draft | send, or null to follow the Job sites setting. */
  sendPolicy: z.enum(['draft', 'send']).nullable().catch(null),
  enabled: z.boolean(),
  createdBy: z.string(),
  lastCheckedAt: z.string().nullable(),
  lastCheckNote: z.string().nullable(),
  /** The sweep schedule: the owner's interval, when the next sweep is due, and how the site stands. */
  sweep: sweepSchema,
  jobCount: z.number(),
  /** Whether the gateway keeps the site's logo; older gateways do not send it. */
  hasLogo: z.boolean().catch(false),
  logoUpdatedAt: z.string().nullable().catch(null),
  /**
   * Who reads it (W1-1 to W1-4). Older gateways and our server do not send these, so each falls back to "not
   * known": the page then shows no reader line and no choice.
   */
  /** "gateway": the gateway reads its jobs feed itself this round; "agent": the agent sweeps it. */
  sweptBy: z.enum(['gateway', 'agent']).nullable().catch(null),
  /** What the gateway's last read of the feed found, or why it failed. */
  collectNote: z.string().nullable().catch(null),
  collectedAt: z.string().nullable().catch(null),
  /** The owner's choice: true "Gateway helps", false "Your agent only", null when the gateway does not have it. */
  gatewayHelp: z.boolean().nullable().catch(null),
  /** The gateway's read failed this round, so the agent sweeps it (collectNote says why). */
  handedBack: z.boolean().catch(false),
  /** From the agent's last check: jobs reported since the check before, and listings passed over (null: not said). */
  lastReportedCount: z.number().int().nonnegative().nullable().catch(null),
  lastPassedOverCount: z.number().int().nonnegative().nullable().catch(null),
  /** Listings the gateway holds from the site's feed (not jobs until the agent reports them); older gateways and our server do not send it. */
  listingCount: z.number().int().nonnegative().nullable().catch(null),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type JobSite = z.infer<typeof jobSiteSchema>;

/** A job alert inbox; mirrors the gateway's EmailAccountDto. The password is never sent, only that one is saved. */
export const emailInboxSchema = z.object({
  id: z.string(),
  address: z.string(),
  host: z.string(),
  port: z.number(),
  senders: z.array(z.string()),
  enabled: z.boolean(),
  passwordSet: z.literal(true),
  lastCheckedAt: z.string().nullable(),
  lastError: z.string().nullable(),
  /** Whether it is searched for replies to applications; undefined from gateways that cannot do that. */
  checkReplies: z.boolean().optional().catch(undefined),
  /** Whether answers that name no company are shown too; undefined from gateways that cannot do that. */
  checkUnnamed: z.boolean().optional().catch(undefined),
  repliesCheckedAt: z.string().nullable().catch(null),
  repliesError: z.string().nullable().catch(null),
  /** How the agent should treat jobs from this inbox, in your words (older gateways do not send it). */
  instructions: z.string().nullable().catch(null),
  /** draft | send, or null to follow the Alert emails setting. */
  sendPolicy: z.enum(['draft', 'send']).nullable().catch(null),
  /** Jobs found through this inbox since the gateway started recording it; null from older gateways. */
  jobCount: z.number().nullable().catch(null),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type EmailInbox = z.infer<typeof emailInboxSchema>;

/** GET /api/email-accounts: every inbox, and the senders a new inbox gets when none are given. */
export const emailInboxListSchema = z.object({ items: z.array(emailInboxSchema), defaultSenders: z.array(z.string()), canCheckUnnamed: z.boolean().default(false) });

/** An application the owner may still hear back about; mirrors the gateway's ExpectedReplyDto. */
export const expectedReplySchema = z.object({
  jobId: z.string(),
  company: z.string().nullable(),
  title: z.string().nullable(),
  appliedAt: z.string(),
  appliedWith: z.string().nullable(),
  search: z.enum(['applied_inbox', 'every_inbox', 'not_checked', 'not_added']).catch('every_inbox'),
});
export type ExpectedReply = z.infer<typeof expectedReplySchema>;
export const expectedRepliesSchema = z.object({ items: z.array(expectedReplySchema) });

/** An email that may answer an application; mirrors the gateway's ReplyDto. */
export const replySchema = z.object({
  id: z.string(),
  fromName: z.string().nullable(),
  fromAddress: z.string().nullable(),
  subject: z.string().nullable(),
  text: z.string().nullable(),
  receivedAt: z.string(),
  /** It names no company the owner applied to: they are asked which job it is about. */
  unmatched: z.boolean().default(false),
  /** With unmatched: the sender's next email goes to the job they choose by itself. */
  remembers: z.boolean().default(false),
  /** Applications it may be about, likeliest first. */
  jobs: z.array(z.object({ jobId: z.string(), title: z.string().nullable(), company: z.string().nullable(), status: z.string(), appliedAt: z.string().nullable() })),
});
export type Reply = z.infer<typeof replySchema>;
export const repliesSchema = z.object({ items: z.array(replySchema) });
/** What the owner says an email means: an answer, or that it only confirms the application, or is about nothing here. */
export type ReplyResult = JobOutcome | 'receipt' | 'not_related';

export const chatSchema = z.object({
  id: z.string(),
  /** whatsapp | telegram (older gateways do not send it) */
  platform: z.string().default('whatsapp'),
  type: z.string(),
  name: z.string().nullable(),
  monitored: z.boolean(),
  role: z.string().nullable(),
  /** How the agent should treat this chat, in your words. */
  instructions: z.string().nullable().catch(null),
  /** draft | send, or null to follow its app's setting. */
  sendPolicy: z.enum(['draft', 'send']).nullable().catch(null),
  messageCount: z.number(),
  /** Whether the gateway keeps a picture for it (watched chats only); older gateways do not send it. */
  hasPicture: z.boolean().catch(false),
  pictureUpdatedAt: z.string().nullable().catch(null),
  /** When its newest stored message was sent (null for unwatched chats and older gateways). */
  lastMessageAt: z.string().nullable().catch(null),
  /** Jobs and leads found in the chat, duplicates left out. */
  jobCount: z.number().catch(0),
  /** Jobs and leads posted in the chat in the last 7 days, duplicates left out. */
  week: z.object({ jobs: z.number(), leads: z.number() }).catch({ jobs: 0, leads: 0 }),
  /** Suggested chats only: the word in its name that suggests jobs ("jobs", "hiring"). */
  matchedWord: z.string().optional().catch(undefined),
  /** The newest stored message, for the chat list's preview line (null for unwatched chats and older gateways). */
  lastMessage: z
    .object({
      id: z.string(),
      type: z.string(),
      preview: z.string().nullable(),
      sentAt: z.string(),
      fromMe: z.boolean(),
      isForwarded: z.boolean(),
      /** Who sent it, by display name (not yet sent by the gateway; see the plan's decision a). */
      senderName: z.string().nullish().catch(null),
    })
    .nullable()
    .catch(null),
});
export type Chat = z.infer<typeof chatSchema>;

export const messageSchema = z.object({
  id: z.string(),
  chatId: z.string(),
  chatRole: z.string().nullable(),
  chatName: z.string().nullish(),
  platform: z.enum(['whatsapp', 'telegram']).catch('whatsapp'),
  type: z.string(),
  text: z.string().nullable(),
  ocrText: z.string().nullable(),
  transcript: z.string().nullable(),
  mediaStatus: z.string(),
  mediaUrl: z.string().nullable(),
  /** File type and name as sent (e.g. an image sent as a document). */
  media: z
    .object({
      mimetype: z.string().optional(),
      fileName: z.string().optional(),
      fileSize: z.number().optional(),
      /** A voice note's length, shown before it plays (null for notes stored before lengths were kept). */
      seconds: z.number().nullish().catch(null),
    })
    .nullish()
    .catch(null),
  links: z.array(z.string()),
  emails: z.array(z.string()),
  isForwarded: z.boolean(),
  fromMe: z.boolean(),
  /** Who sent it, by display name, in watched chats only; null for your own and until the gateway sends it. */
  senderName: z.string().nullish().catch(null),
  sentAt: z.string(),
  origin: z.string(),
  editedAt: z.string().nullable(),
  deletedAt: z.string().nullable(),
  /** The job or lead this message became, for "Became a job: …" (older gateways do not send it). */
  job: z.object({ id: z.string(), title: z.string().nullable(), status: z.string() }).nullable().catch(null),
});
export type Message = z.infer<typeof messageSchema>;

export const pageOf = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item), nextCursor: z.string().nullable() });

/** GET /api/chats: a page of chats plus how many match across all pages (older gateways do not send it). */
export const chatPageSchema = z.object({ items: z.array(chatSchema), nextCursor: z.string().nullable(), total: z.number().nullable().catch(null) });

/** A search result: a message, or (from website and alert-email sources) a job. */
export const searchHitsSchema = z.object({
  items: z.array(z.union([z.object({ score: z.number(), message: messageSchema }), z.object({ score: z.number(), job: jobSchema })])),
});
export type SearchHit = z.infer<typeof searchHitsSchema>['items'][number];

/** draft: the agent drafts, you approve. send: the agent may send itself. Mirrors the gateway. */
export const sendPolicySchema = z.enum(['draft', 'send']);
export type SendPolicy = z.infer<typeof sendPolicySchema>;

/** Where standing instructions live: general (everything) or one platform. */
export const instructionTargetSchema = z.enum(['general', 'whatsapp', 'telegram', 'web', 'email']);
export type InstructionTarget = z.infer<typeof instructionTargetSchema>;
export const instructionPlatformSchema = instructionTargetSchema.exclude(['general']);
export type InstructionPlatform = z.infer<typeof instructionPlatformSchema>;

/** PUT /api/instructions/:target answers with the saved row. */
export const savedInstructionsSchema = z.object({
  platform: instructionTargetSchema,
  instructions: z.string().nullable(),
  sendPolicy: sendPolicySchema.nullable(),
  updatedAt: z.string().nullable(),
});

const levelFields = {
  instructions: z.string().nullable(),
  sendPolicy: sendPolicySchema.nullable(),
  /** What applies after following the levels above: the agent sends or drafts. */
  effectiveSendPolicy: sendPolicySchema,
};

/** GET /api/instructions: general, per platform, plus the chats and sites that have their own. */
export const instructionsSchema = z.object({
  general: z.object({ ...levelFields, updatedAt: z.string().nullable() }),
  platforms: z.array(z.object({ platform: instructionPlatformSchema, ...levelFields, updatedAt: z.string().nullable() })),
  chats: z.array(z.object({ id: z.string(), ...levelFields })),
  sources: z.array(z.object({ id: z.string(), ...levelFields })),
  /** Alert inboxes with their own instructions or send setting (ids only; older gateways do not send it). */
  inboxes: z.array(z.object({ id: z.string(), ...levelFields })).catch([]),
});
export type Instructions = z.infer<typeof instructionsSchema>;

/** Dictated text the owner's agent tidies; mirrors the gateway's Dictation. */
export const dictationSchema = z.object({
  id: z.string(),
  text: z.string(),
  subject: z.string().nullable(),
  status: z.enum(['pending', 'done']),
  tidiedText: z.string().nullable(),
  createdAt: z.string(),
});
export type Dictation = z.infer<typeof dictationSchema>;
