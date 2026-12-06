import type { Prisma } from '../generated/prisma/client.js';
import { TELEGRAM_PREFIX } from '../telegram/normalize.js';

/** The chat apps the gateway reads. Websites are a third source, for jobs only. */
export type ChatPlatform = 'whatsapp' | 'telegram';

/** Chats of one app, as a Prisma filter: Telegram chat ids start with "tg:", WhatsApp ids never do. */
export function chatPlatformWhere(platforms: ChatPlatform | ChatPlatform[] | undefined): Prisma.ChatWhereInput {
  const list = platforms === undefined ? [] : Array.isArray(platforms) ? platforms : [platforms];
  // Both apps (or none named) means no filter.
  const platform = list.length === 1 ? list[0] : undefined;
  if (platform === 'telegram') return { jid: { startsWith: TELEGRAM_PREFIX } };
  if (platform === 'whatsapp') return { NOT: { jid: { startsWith: TELEGRAM_PREFIX } } };
  return {};
}
