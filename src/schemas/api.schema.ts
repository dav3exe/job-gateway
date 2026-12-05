import { z } from 'zod';
import { normalizeWebUrl } from '../lib/url.js';
import { chatTypeSchema, messageTypeSchema } from './normalized-event.schema.js';

const booleanString = z.enum(['true', 'false']).transform((value) => value === 'true');
export const chatRoleSchema = z.enum(['job_source', 'self']);

/** One or more apps, as `platform=whatsapp` or `platform=whatsapp,telegram`. */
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
  type: chatTypeSchema.optional(),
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
  })
  .refine((body) => body.monitored !== undefined || body.role !== undefined, {
    error: 'Send at least one of: monitored, role.',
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

export const jobStatusSchema = z.enum(['new', 'shortlisted', 'skipped', 'applied', 'duplicate']);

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
  })
  .refine((body) => body.status !== undefined || body.note !== undefined || body.extracted !== undefined, {
    error: 'Send at least one of: status, note, extracted.',
  });
export type UpdateJobBody = z.infer<typeof updateJobBodySchema>;

/** A job an agent found on a website. Repeating the same url returns the job already stored. */
export const createJobBodySchema = z.strictObject({
  url: webUrlSchema,
  title: z.string().trim().min(2).max(200),
  company: z.string().trim().min(1).max(200).optional(),
  location: z.string().trim().min(1).max(200).optional(),
  /** The listing text as shown on the site (requirements, how to apply, salary, ...). */
  description: z.string().trim().min(20).max(20_000),
  postedAt: z.iso.datetime({ offset: true }).transform((value) => new Date(value)).optional(),
  sourceId: z.string().min(1).max(64).optional(),
  // An agent may report a job it already acted on. "duplicate" is set by the gateway only.
  status: jobStatusSchema.exclude(['duplicate']).default('new'),
  note: z.string().trim().max(2000).optional(),
  extracted: updateJobBodySchema.shape.extracted.unwrap().unwrap().optional(),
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
  })
  .refine((body) => body.name !== undefined || body.searchFor !== undefined || body.enabled !== undefined, {
    error: 'Send at least one of: name, searchFor, enabled.',
  });
export type UpdateSourceBody = z.infer<typeof updateSourceBodySchema>;

/** An agent reports that it searched a source, with what it found or why it could not. */
export const sourceCheckBodySchema = z.strictObject({
  note: z.string().trim().min(1).max(1000),
});

/** Destructive calls need an explicit confirmation so an agent cannot trigger them by accident. */
export const purgeQuerySchema = z.object({
  confirm: z.literal('true', { error: 'Add ?confirm=true to delete stored messages.' }),
});
export const logoutBodySchema = z.strictObject({
  confirm: z.literal('LOGOUT', { error: 'Send { "confirm": "LOGOUT" } to unlink the device.' }),
});
