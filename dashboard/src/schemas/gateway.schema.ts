import { z } from 'zod';

/** Mirrors the gateway API's response shapes (src/services/*.service.ts DTOs), field names unchanged. */

export const jobStatusSchema = z.enum(['new', 'shortlisted', 'skipped', 'applied', 'duplicate']);
export type JobStatus = z.infer<typeof jobStatusSchema>;
export const settableStatusSchema = z.enum(['new', 'shortlisted', 'skipped', 'applied']);
export type SettableStatus = z.infer<typeof settableStatusSchema>;
export const sourceSchema = z.enum(['job_source', 'self']);
export type Source = z.infer<typeof sourceSchema>;

export const healthSchema = z.object({
  status: z.literal('ok'),
  whatsapp: z.string(),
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
  createdAt: z.string(),
  updatedAt: z.string(),
  statusChangedAt: z.string().nullable(),
  post: z.object({
    messageId: z.string(),
    source: z.string().nullable(),
    chatName: z.string().nullish(),
    type: z.string(),
    text: z.string().nullable(),
    ocrText: z.string().nullable(),
    links: z.array(z.string()),
    emails: z.array(z.string()),
    isForwarded: z.boolean(),
    sentAt: z.string(),
    deletedAt: z.string().nullable(),
    mediaUrl: z.string().nullable(),
  }),
});
export type Job = z.infer<typeof jobSchema>;

export const messageSchema = z.object({
  id: z.string(),
  chatId: z.string(),
  chatRole: z.string().nullable(),
  chatName: z.string().nullish(),
  type: z.string(),
  text: z.string().nullable(),
  ocrText: z.string().nullable(),
  transcript: z.string().nullable(),
  mediaStatus: z.string(),
  mediaUrl: z.string().nullable(),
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

export const searchHitsSchema = z.object({ items: z.array(z.object({ score: z.number(), message: messageSchema })) });
export type SearchHit = z.infer<typeof searchHitsSchema>['items'][number];
