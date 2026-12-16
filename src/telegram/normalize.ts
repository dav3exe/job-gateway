import type { ChatRef, MediaInfo, MediaRef, MessageType, NormalizedEvent } from '../schemas/normalized-event.schema.js';

/** Chat ids from Telegram are stored with this prefix, so they never collide with WhatsApp JIDs. */
export const TELEGRAM_PREFIX = 'tg:';
/** Marks a media reference as a Telegram download (see MediaRouter). */
export const TELEGRAM_MEDIA_KEY = 'telegram';

export const telegramChatJid = (chatId: string): string => `${TELEGRAM_PREFIX}${chatId}`;
export const isTelegramJid = (jid: string): boolean => jid.startsWith(TELEGRAM_PREFIX);

/** Name shown for your own Telegram "Saved Messages" chat. */
export const SAVED_MESSAGES_NAME = 'Saved Messages';

/**
 * The parts of a Telegram message the gateway uses, taken off mtcute objects by the adapter so this
 * mapping stays plain and testable. Private chats are left out on purpose, so other people's DMs and
 * their names are never stored. The one exception is your own Saved Messages (isSaved), which works
 * like the WhatsApp second number: forwards and notes you send yourself.
 */
export interface TelegramMessageLike {
  chatId: string;
  chatKind: 'group' | 'channel' | 'private';
  chatTitle?: string | undefined;
  /** True for the private chat with yourself (Saved Messages). */
  isSaved?: boolean | undefined;
  id: number;
  /** Unix seconds, as Telegram sends it. */
  date: number;
  text: string;
  out: boolean;
  forwarded: boolean;
  replyToId?: number | undefined;
  media?:
    | { kind: 'photo' }
    | {
        kind: 'document';
        mimeType?: string | undefined;
        size?: number | undefined;
        fileName?: string | undefined;
        /** Length of a voice note or audio file, in seconds. */
        seconds?: number | undefined;
      }
    | { kind: 'other' }
    | undefined;
}

export function telegramChatRef(chat: { chatId: string; chatKind: 'group' | 'channel' | 'individual'; chatTitle?: string | undefined }): ChatRef {
  return {
    jid: telegramChatJid(chat.chatId),
    type: chat.chatKind,
    ...(chat.chatTitle ? { name: chat.chatTitle } : {}),
  };
}

function documentType(mimeType: string | undefined): MessageType {
  if (!mimeType) return 'document';
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType.startsWith('audio/')) return 'audio';
  if (mimeType.startsWith('video/')) return 'video';
  return 'document';
}

/** One Telegram message as the gateway's own event, or null for messages it does not keep. */
export function normalizeTelegramMessage(message: TelegramMessageLike): NormalizedEvent | null {
  if (message.chatKind === 'private' && !message.isSaved) return null;
  const chat =
    message.chatKind === 'private'
      ? telegramChatRef({ chatId: message.chatId, chatKind: 'individual', chatTitle: SAVED_MESSAGES_NAME })
      : telegramChatRef({ chatId: message.chatId, chatKind: message.chatKind, chatTitle: message.chatTitle });
  const ref = (kind: MediaRef['kind']): MediaRef => ({
    kind,
    mediaKey: TELEGRAM_MEDIA_KEY,
    url: `${telegramChatJid(message.chatId)}/${String(message.id)}`,
  });

  let type: MessageType = 'text';
  let media: MediaInfo | undefined;
  let mediaRef: MediaRef | undefined;
  if (message.media?.kind === 'photo') {
    type = 'image';
    media = { mimetype: 'image/jpeg' };
    mediaRef = ref('image');
  } else if (message.media?.kind === 'document') {
    type = documentType(message.media.mimeType);
    media = {
      ...(message.media.mimeType ? { mimetype: message.media.mimeType } : {}),
      ...(message.media.size !== undefined ? { fileSize: message.media.size } : {}),
      ...(message.media.fileName ? { fileName: message.media.fileName } : {}),
      ...(message.media.seconds !== undefined ? { seconds: message.media.seconds } : {}),
    };
    if (type === 'image' || type === 'audio' || type === 'document') mediaRef = ref(type);
  } else if (message.media?.kind === 'other') {
    type = message.text ? 'text' : 'unsupported';
  }

  return {
    kind: 'message',
    chat,
    waMessageId: String(message.id),
    fromMe: message.out,
    type,
    ...(message.text ? { text: message.text } : {}),
    isForwarded: message.forwarded,
    ...(message.replyToId !== undefined ? { quotedWaMessageId: String(message.replyToId) } : {}),
    sentAt: new Date(message.date * 1000),
    ...(media ? { media } : {}),
    ...(mediaRef ? { mediaRef } : {}),
  };
}
