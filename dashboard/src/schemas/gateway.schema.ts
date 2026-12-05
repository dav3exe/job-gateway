import { z } from 'zod';

/** Mirrors the gateway API's response shapes (src/services/*.service.ts DTOs), field names unchanged. */

export const jobStatusSchema = z.enum(['new', 'shortlisted', 'skipped', 'applied', 'duplicate']);
export type JobStatus = z.infer<typeof jobStatusSchema>;
export const settableStatusSchema = z.enum(['new', 'shortlisted', 'skipped', 'applied']);
export type SettableStatus = z.infer<typeof settableStatusSchema>;
export const sourceSchema = z.enum(['job_source', 'self', 'website']);
export type Source = z.infer<typeof sourceSchema>;

export const healthSchema = z.object({
  status: z.literal('ok'),
  whatsapp: z.string(),
  /** off | open (older gateways do not send it) */
  telegram: z.string().catch('off'),
  /** Chats being watched on each app. */
  watching: z.object({ whatsapp: z.number(), telegram: z.number() }).catch({ whatsapp: 0, telegram: 0 }),
  emailAlerts: z
    .object({ enabled: z.boolean(), lastCheckedAt: z.string().nullable(), lastError: z.string().nullable() })
    .catch({ enabled: false, lastCheckedAt: null, lastError: null }),
  lastMessageReceivedAt: z.string().nullable(),
});
export type Health = z.infer<typeof healthSchema>;

export const summarySchema = z.object({
  new: z.number(),
  shortlisted: z.number(),
  skipped: z.number(),
  applied: z.number(),
  duplicate: z.number(),
});
export type Summary = z.infer<typeof summarySchema>;

export const capabilitiesSchema = z.record(z.string(), z.object({ status: z.string(), note: z.string() }));
export type Capabilities = z.infer<typeof capabilitiesSchema>;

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
  createdAt: z.string(),
  updatedAt: z.string(),
  statusChangedAt: z.string().nullable(),
  post: z.object({
    /** null for jobs an agent reported from a website. */
    messageId: z.string().nullable(),
    source: z.string().nullable(),
    chatName: z.string().nullish(),
    /** whatsapp | telegram | web (older gateways do not send it) */
    platform: z.enum(['whatsapp', 'telegram', 'web', 'email']).catch('whatsapp'),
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

export const jobSiteSchema = z.object({
  id: z.string(),
  kind: z.string(),
  name: z.string(),
  url: z.string(),
  searchFor: z.string().nullable(),
  /** How the agent should treat this site, in your words. */
  instructions: z.string().nullable().catch(null),
  enabled: z.boolean(),
  createdBy: z.string(),
  lastCheckedAt: z.string().nullable(),
  lastCheckNote: z.string().nullable(),
  jobCount: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type JobSite = z.infer<typeof jobSiteSchema>;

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
  messageCount: z.number(),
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
  media: z.object({ mimetype: z.string().optional(), fileName: z.string().optional(), fileSize: z.number().optional() }).nullish().catch(null),
  links: z.array(z.string()),
  emails: z.array(z.string()),
  isForwarded: z.boolean(),
  fromMe: z.boolean(),
  sentAt: z.string(),
  origin: z.string(),
  editedAt: z.string().nullable(),
  deletedAt: z.string().nullable(),
});
export type Message = z.infer<typeof messageSchema>;

export const pageOf = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item), nextCursor: z.string().nullable() });

/** A search result: a message, or (from website and alert-email sources) a job. */
export const searchHitsSchema = z.object({
  items: z.array(z.union([z.object({ score: z.number(), message: messageSchema }), z.object({ score: z.number(), job: jobSchema })])),
});
export type SearchHit = z.infer<typeof searchHitsSchema>['items'][number];

/** Platforms that carry standing instructions for the agent. */
export const instructionPlatformSchema = z.enum(['whatsapp', 'telegram', 'web', 'email']);
export type InstructionPlatform = z.infer<typeof instructionPlatformSchema>;

export const platformInstructionsSchema = z.object({
  platform: instructionPlatformSchema,
  instructions: z.string().nullable(),
  updatedAt: z.string().nullable(),
});

/** GET /api/instructions: per platform, plus the chats and sites that have their own. */
export const instructionsSchema = z.object({
  platforms: z.array(platformInstructionsSchema),
  chats: z.array(z.object({ id: z.string(), instructions: z.string() })),
  sources: z.array(z.object({ id: z.string(), instructions: z.string() })),
});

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
