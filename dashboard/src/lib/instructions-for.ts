import { z } from 'zod';
import type { SourcePlatform } from '@/components/source-icon';
import type { PictureChat, PictureSite } from '@/components/source-picture';
import { selfChatName } from './job-view';
import type { Chat, EmailInbox, Instructions, JobSite, SendPolicy } from '@/schemas/gateway.schema';

/**
 * What "Instructions for your agent" can be set for, as written in /agent?view=instructions&for=: general (everything), an
 * app, or one watched chat, job website or alert inbox.
 */
export const instructionsForSchema = z.union([
  z.enum(['general', 'whatsapp', 'telegram', 'web', 'email']),
  z.string().regex(/^(chat|site|inbox):[a-z0-9]{1,64}$/i),
]);

/**
 * Which choice the editor opens on for an address's ?for=, and what to say when that one is not on the list: its
 * list did not load (it may well still exist), or it loaded without it (no longer watched, or removed). Either way
 * the editor waits for a choice.
 */
export function openingChoice(
  asked: string | undefined,
  choices: InstructionsChoice[],
  listFailed: Partial<Record<'chat' | 'site' | 'inbox', boolean>>,
): { initial: string; notice: string | null } {
  if (asked === undefined || asked === 'general') return { initial: 'general', notice: null };
  const parsed = instructionsForSchema.safeParse(asked);
  if (parsed.success && choices.some((choice) => choice.value === parsed.data)) return { initial: parsed.data, notice: null };
  const kind = parsed.success ? parsed.data.split(':')[0] : undefined;
  const failed = (kind === 'chat' || kind === 'site' || kind === 'inbox') && listFailed[kind] === true;
  return {
    initial: 'general',
    notice: failed
      ? 'Could not load that source just now, so its instructions cannot be shown. Reload the page to try again.'
      : 'That source is not watched any more, or was removed.',
  };
}

/** One choice in the "For" dropdown, with what its form needs. */
export interface InstructionsChoice {
  value: string;
  /** The dropdown's group heading. */
  group: string;
  /** The words in the dropdown. */
  label: string;
  /**
   * What the instructions are about, for the box's label ("Reerac Group 5", "WhatsApp"). It is also sent
   * to the agent with Polish and Speak, so it never holds an inbox address.
   */
  subject: string;
  icon: SourcePlatform | null;
  /** The chat's picture or the site's logo, shown instead of the icon when there is one. */
  picture?: { chat?: PictureChat; site?: PictureSite };
  instructions: string | null;
  sendPolicy: SendPolicy | null;
  /** The level above, for "Follow ..."; null for general. */
  inherits: { label: string; policy: SendPolicy } | null;
}

export const PLATFORM_LABELS: Record<SourcePlatform, string> = { whatsapp: 'WhatsApp', telegram: 'Telegram', web: 'Job websites', email: 'Alert emails' };

/**
 * Every choice, in dropdown order: general, the four apps, then each watched chat (by app), job website
 * and alert inbox. Chats come from the watched list, so a chat with no instructions yet is there too.
 */
export function instructionsChoices(instructions: Instructions, chats: Chat[], sites: JobSite[], inboxes: EmailInbox[]): InstructionsChoice[] {
  const general = instructions.general;
  const platform = Object.fromEntries(instructions.platforms.map((setting) => [setting.platform, setting])) as Partial<Record<SourcePlatform, Instructions['platforms'][number]>>;
  const follow = (app: SourcePlatform) => ({ label: PLATFORM_LABELS[app], policy: platform[app]?.effectiveSendPolicy ?? general.effectiveSendPolicy });

  const choices: InstructionsChoice[] = [
    { value: 'general', group: 'All jobs', label: 'Everything', subject: 'everything', icon: null, instructions: general.instructions, sendPolicy: general.sendPolicy, inherits: null },
  ];
  for (const app of ['whatsapp', 'telegram', 'web', 'email'] as const) {
    const setting = platform[app];
    choices.push({
      value: app,
      group: 'Apps',
      label: PLATFORM_LABELS[app],
      subject: PLATFORM_LABELS[app],
      icon: app,
      instructions: setting?.instructions ?? null,
      sendPolicy: setting?.sendPolicy ?? null,
      inherits: { label: 'Everything', policy: general.effectiveSendPolicy },
    });
  }
  const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' });
  for (const app of ['whatsapp', 'telegram'] as const) {
    const ofApp = chats.filter((chat) => chat.monitored && (chat.platform === 'telegram' ? 'telegram' : 'whatsapp') === app);
    for (const chat of ofApp.sort((a, b) => byName(a.name ?? '', b.name ?? ''))) {
      const name = chat.role === 'self' ? selfChatName(chat) : (chat.name ?? 'Unnamed chat');
      choices.push({
        value: `chat:${chat.id}`,
        group: `${PLATFORM_LABELS[app]} chats`,
        label: name,
        subject: name,
        icon: app,
        picture: { chat: { id: chat.id, hasPicture: chat.hasPicture, pictureUpdatedAt: chat.pictureUpdatedAt } },
        instructions: chat.instructions,
        sendPolicy: chat.sendPolicy,
        inherits: follow(app),
      });
    }
  }
  for (const site of [...sites].sort((a, b) => byName(a.name, b.name))) {
    choices.push({ value: `site:${site.id}`, group: 'Job websites', label: site.name, subject: site.name, icon: 'web', picture: { site: { id: site.id, hasLogo: site.hasLogo, logoUpdatedAt: site.logoUpdatedAt } }, instructions: site.instructions, sendPolicy: site.sendPolicy, inherits: follow('web') });
  }
  for (const inbox of inboxes) {
    // The address is the owner's label only. `subject` goes to the agent with Polish and Speak
    // (GET /api/dictation is open to the agent key), and agents never see inbox addresses.
    choices.push({ value: `inbox:${inbox.id}`, group: 'Alert emails', label: inbox.address, subject: 'this alert inbox', icon: 'email', instructions: inbox.instructions, sendPolicy: inbox.sendPolicy, inherits: follow('email') });
  }
  return choices;
}
