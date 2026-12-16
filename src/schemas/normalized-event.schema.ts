import { z } from 'zod';

/**
 * The gateway's own event shapes. Everything outside src/whatsapp/ works with these,
 * never with Baileys types, so the WhatsApp library can be swapped without touching storage.
 */

export const chatTypeSchema = z.enum(['individual', 'group', 'channel']);
export type ChatType = z.infer<typeof chatTypeSchema>;

export const messageTypeSchema = z.enum([
  'text',
  'image',
  'video',
  'audio',
  'document',
  'sticker',
  'location',
  'contact',
  'poll',
  'unsupported',
]);
export type MessageType = z.infer<typeof messageTypeSchema>;

export const messageOriginSchema = z.enum(['live', 'offline', 'history']);
export type MessageOrigin = z.infer<typeof messageOriginSchema>;

export const chatRefSchema = z.object({
  jid: z.string().min(1),
  altJid: z.string().min(1).optional(),
  type: chatTypeSchema,
  name: z.string().optional(),
});
export type ChatRef = z.infer<typeof chatRefSchema>;

export const mediaInfoSchema = z.object({
  mimetype: z.string().optional(),
  fileSize: z.number().nonnegative().optional(),
  fileName: z.string().optional(),
  /** A voice note's or audio file's length in whole seconds, as the app reports it. */
  seconds: z.number().nonnegative().optional(),
});
export type MediaInfo = z.infer<typeof mediaInfoSchema>;

export const mediaKindSchema = z.enum(['image', 'video', 'audio', 'document', 'sticker']);
export type MediaKind = z.infer<typeof mediaKindSchema>;

/**
 * What is needed to download and decrypt a media file later. It grants access to the file,
 * so it is stored encrypted and never returned by the API.
 */
export const mediaRefSchema = z.object({
  kind: mediaKindSchema,
  mediaKey: z.string().min(1),
  directPath: z.string().optional(),
  url: z.string().optional(),
});
export type MediaRef = z.infer<typeof mediaRefSchema>;

const messageEventSchema = z.object({
  kind: z.literal('message'),
  chat: chatRefSchema,
  waMessageId: z.string().min(1),
  senderJid: z.string().optional(),
  senderAltJid: z.string().optional(),
  fromMe: z.boolean(),
  type: messageTypeSchema,
  text: z.string().optional(),
  isForwarded: z.boolean(),
  quotedWaMessageId: z.string().optional(),
  sentAt: z.date(),
  media: mediaInfoSchema.optional(),
  mediaRef: mediaRefSchema.optional(),
});

const editEventSchema = z.object({
  kind: z.literal('edit'),
  chat: chatRefSchema,
  targetWaMessageId: z.string().min(1),
  text: z.string(),
  editedAt: z.date(),
});

const revokeEventSchema = z.object({
  kind: z.literal('revoke'),
  chat: chatRefSchema,
  targetWaMessageId: z.string().min(1),
  deletedAt: z.date(),
});

export const normalizedEventSchema = z.discriminatedUnion('kind', [
  messageEventSchema,
  editEventSchema,
  revokeEventSchema,
]);
export type NormalizedEvent = z.infer<typeof normalizedEventSchema>;
export type MessageEvent = z.infer<typeof messageEventSchema>;
export type EditEvent = z.infer<typeof editEventSchema>;
export type RevokeEvent = z.infer<typeof revokeEventSchema>;

/** Result of normalizing one raw message: an event, or the reason it was skipped. */
export type NormalizeResult = { ok: true; event: NormalizedEvent } | { ok: false; reason: string };
