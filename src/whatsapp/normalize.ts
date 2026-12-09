import {
  getContentType,
  isJidGroup,
  isJidNewsletter,
  isLidUser,
  isPnUser,
  normalizeMessageContent,
  proto,
  type Chat,
  type WAMessage,
} from '@whiskeysockets/baileys';
import {
  normalizedEventSchema,
  type ChatRef,
  type ChatType,
  type MediaInfo,
  type MediaKind,
  type MediaRef,
  type MessageType,
  type NormalizeResult,
} from '../schemas/normalized-event.schema.js';

type Content = proto.IMessage;
type LongLike = { toNumber: () => number };
type NumberLike = number | LongLike | null | undefined;

const CONTENT_TYPES: Partial<Record<keyof Content, MessageType>> = {
  conversation: 'text',
  extendedTextMessage: 'text',
  imageMessage: 'image',
  videoMessage: 'video',
  ptvMessage: 'video',
  audioMessage: 'audio',
  documentMessage: 'document',
  stickerMessage: 'sticker',
  locationMessage: 'location',
  liveLocationMessage: 'location',
  contactMessage: 'contact',
  contactsArrayMessage: 'contact',
  pollCreationMessage: 'poll',
  pollCreationMessageV2: 'poll',
  pollCreationMessageV3: 'poll',
};

/** Ignored without storing: reactions and receipts are not messages, and polls updates are encrypted votes. */
const SKIPPED_CONTENT = new Set<keyof Content>(['reactionMessage', 'pollUpdateMessage', 'senderKeyDistributionMessage']);

export function chatTypeOf(jid: string): ChatType | undefined {
  if (isJidGroup(jid)) return 'group';
  if (isJidNewsletter(jid)) return 'channel';
  if (isLidUser(jid) || isPnUser(jid)) return 'individual';
  // status@broadcast, broadcast lists and anything else are out of scope.
  return undefined;
}

export function chatRefFromKey(key: WAMessage['key']): ChatRef | undefined {
  const jid = key.remoteJid;
  if (!jid) return undefined;
  const type = chatTypeOf(jid);
  if (!type) return undefined;
  const altJid = key.remoteJidAlt && key.remoteJidAlt !== jid ? key.remoteJidAlt : undefined;
  return { jid, type, ...(altJid ? { altJid } : {}) };
}

/** History sync chats carry the group name and, for 1:1 chats, the other identity (pnJid or lidJid). */
export function chatRefFromHistoryChat(chat: Chat): ChatRef | undefined {
  const jid = chat.id;
  if (!jid) return undefined;
  const type = chatTypeOf(jid);
  if (!type) return undefined;
  const alt = [chat.pnJid, chat.lidJid].find((candidate) => candidate && candidate !== jid);
  const name = chat.name ?? undefined;
  return { jid, type, ...(alt ? { altJid: alt } : {}), ...(name ? { name } : {}) };
}

export function normalizeMessage(message: WAMessage): NormalizeResult {
  const chat = chatRefFromKey(message.key);
  if (!chat) return skip('unsupported chat');
  const waMessageId = message.key.id;
  if (!waMessageId) return skip('missing message id');
  const sentAtSeconds = toNumber(message.messageTimestamp);
  if (sentAtSeconds === undefined) return skip('missing timestamp');
  const sentAt = new Date(sentAtSeconds * 1000);

  const content = normalizeMessageContent(message.message);
  if (!content) return skip(message.messageStubType ? 'system stub' : 'empty message');
  const contentType = getContentType(content);
  if (!contentType) return skip('unknown content');

  if (contentType === 'protocolMessage') return normalizeProtocol(content, chat, sentAt);
  if (SKIPPED_CONTENT.has(contentType)) return skip(contentType);

  const contextInfo = contextInfoOf(content);
  const text = textOf(content);
  const media = mediaOf(content);
  const mediaRef = mediaRefOf(content);
  const event = {
    kind: 'message' as const,
    chat,
    waMessageId,
    fromMe: message.key.fromMe === true,
    type: CONTENT_TYPES[contentType] ?? 'unsupported',
    isForwarded: contextInfo?.isForwarded === true,
    sentAt,
    ...(message.key.participant ? { senderJid: message.key.participant } : {}),
    ...(message.key.participantAlt ? { senderAltJid: message.key.participantAlt } : {}),
    ...(text ? { text } : {}),
    ...(contextInfo?.stanzaId ? { quotedWaMessageId: contextInfo.stanzaId } : {}),
    ...(media ? { media } : {}),
    ...(mediaRef ? { mediaRef } : {}),
  };
  return validate(event);
}

function mediaRefOf(content: Content): MediaRef | undefined {
  const candidates: [MediaKind, proto.Message.IImageMessage | proto.Message.IVideoMessage | proto.Message.IAudioMessage | proto.Message.IDocumentMessage | proto.Message.IStickerMessage | null | undefined][] = [
    ['image', content.imageMessage],
    ['video', content.videoMessage],
    ['audio', content.audioMessage],
    ['document', content.documentMessage],
    ['sticker', content.stickerMessage],
  ];
  for (const [kind, media] of candidates) {
    if (!media?.mediaKey || (!media.directPath && !media.url)) continue;
    return {
      kind,
      mediaKey: Buffer.from(media.mediaKey).toString('base64'),
      ...(media.directPath ? { directPath: media.directPath } : {}),
      ...(media.url ? { url: media.url } : {}),
    };
  }
  return undefined;
}

function normalizeProtocol(content: Content, chat: ChatRef, sentAt: Date): NormalizeResult {
  const protocol = content.protocolMessage;
  const targetWaMessageId = protocol?.key?.id;
  const type = protocol?.type;
  if (type === proto.Message.ProtocolMessage.Type.REVOKE && targetWaMessageId) {
    return validate({ kind: 'revoke', chat, targetWaMessageId, deletedAt: sentAt });
  }
  if (type === proto.Message.ProtocolMessage.Type.MESSAGE_EDIT && targetWaMessageId) {
    const edited = normalizeMessageContent(protocol.editedMessage);
    const text = edited ? textOf(edited) : undefined;
    if (text === undefined) return skip('edit without text');
    const editedAtMs = toNumber(protocol.timestampMs);
    return validate({
      kind: 'edit',
      chat,
      targetWaMessageId,
      text,
      editedAt: editedAtMs === undefined ? sentAt : new Date(editedAtMs),
    });
  }
  // Linked-device sync traffic (history notifications, key shares, settings) is not chat content.
  return skip(`protocol:${type === null || type === undefined ? 'unknown' : String(type)}`);
}

export function textOf(content: Content): string | undefined {
  const text =
    content.conversation ??
    content.extendedTextMessage?.text ??
    content.imageMessage?.caption ??
    content.videoMessage?.caption ??
    content.documentMessage?.caption ??
    content.pollCreationMessage?.name ??
    content.pollCreationMessageV3?.name ??
    undefined;
  return text;
}

function contextInfoOf(content: Content): proto.IContextInfo | undefined {
  const info =
    content.extendedTextMessage?.contextInfo ??
    content.imageMessage?.contextInfo ??
    content.videoMessage?.contextInfo ??
    content.audioMessage?.contextInfo ??
    content.documentMessage?.contextInfo ??
    content.stickerMessage?.contextInfo ??
    content.locationMessage?.contextInfo ??
    content.contactMessage?.contextInfo;
  return info ?? undefined;
}

function mediaOf(content: Content): MediaInfo | undefined {
  const media =
    content.imageMessage ?? content.videoMessage ?? content.audioMessage ?? content.documentMessage ?? content.stickerMessage;
  if (!media) return undefined;
  const fileSize = toNumber(media.fileLength);
  const fileName = content.documentMessage?.fileName ?? undefined;
  const seconds = content.audioMessage?.seconds ?? undefined;
  return {
    ...(media.mimetype ? { mimetype: media.mimetype } : {}),
    ...(fileSize !== undefined ? { fileSize } : {}),
    ...(fileName ? { fileName } : {}),
    ...(seconds !== undefined ? { seconds } : {}),
  };
}

function toNumber(value: NumberLike): number | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'number') return value;
  return value.toNumber();
}

function validate(candidate: unknown): NormalizeResult {
  const parsed = normalizedEventSchema.safeParse(candidate);
  if (!parsed.success) return skip(`invalid: ${parsed.error.issues.map((issue) => issue.path.join('.')).join(', ')}`);
  return { ok: true, event: parsed.data };
}

function skip(reason: string): NormalizeResult {
  return { ok: false, reason };
}
