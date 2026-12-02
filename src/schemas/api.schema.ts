import { z } from 'zod';
import { chatTypeSchema, messageTypeSchema } from './normalized-event.schema.js';

const booleanString = z.enum(['true', 'false']).transform((value) => value === 'true');
export const chatRoleSchema = z.enum(['job_source', 'self']);

export const idParamSchema = z.object({ id: z.string().min(1).max(64) });

const paginationSchema = {
  cursor: z.string().min(1).max(300).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
};

export const listChatsQuerySchema = z.object({
  type: chatTypeSchema.optional(),
  role: z.enum(['job_source', 'self', 'none']).optional(),
  monitored: booleanString.optional(),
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
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

export const chatMessagesQuerySchema = listMessagesQuerySchema.omit({ chatId: true, role: true });

export const jobStatusSchema = z.enum(['new', 'shortlisted', 'skipped', 'applied', 'duplicate']);

export const listJobsQuerySchema = z.object({
  /** Without a status, every job except duplicates is listed. */
  status: jobStatusSchema.optional(),
  source: chatRoleSchema.optional(),
  /** created: newest posts first. decided: most recent status change first (only jobs someone acted on). */
  sort: z.enum(['created', 'decided']).default('created'),
  ...paginationSchema,
});
export type ListJobsQuery = z.infer<typeof listJobsQuerySchema>;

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

/** Destructive calls need an explicit confirmation so an agent cannot trigger them by accident. */
export const purgeQuerySchema = z.object({
  confirm: z.literal('true', { error: 'Add ?confirm=true to delete stored messages.' }),
});
export const logoutBodySchema = z.strictObject({
  confirm: z.literal('LOGOUT', { error: 'Send { "confirm": "LOGOUT" } to unlink the device.' }),
});
