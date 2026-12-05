import type { PrismaClient } from '../lib/prisma.js';
import {
  findChatsWithInstructions,
  findPlatformSettings,
  findSourcesWithInstructions,
  upsertPlatformInstructions,
} from '../models/platform-setting.model.js';
import type { InstructionPlatform, InstructionTarget, SendPolicy } from '../schemas/api.schema.js';
import { isTelegramJid } from '../telegram/normalize.js';

const PLATFORMS: InstructionPlatform[] = ['whatsapp', 'telegram', 'web', 'email'];

/** What the agent does when no level says: draft and let the owner approve. */
const DEFAULT_SEND_POLICY: SendPolicy = 'draft';

/** Values come from validated writes; anything else in the column is treated as unset. */
function asPolicy(value: string | null | undefined): SendPolicy | null {
  return value === 'draft' || value === 'send' ? value : null;
}

export interface GeneralInstructionsDto {
  /** The owner's instructions for everything: what they want, what to avoid, how to work. Read first. */
  instructions: string | null;
  /** The owner's choice, or null when not set (then the agent drafts). */
  sendPolicy: SendPolicy | null;
  /** What applies everywhere nothing more specific says: sendPolicy, else draft. */
  effectiveSendPolicy: SendPolicy;
  updatedAt: string | null;
}

export interface PlatformInstructionsDto {
  /** whatsapp | telegram | web (websites agents search) | email (job alert emails) */
  platform: InstructionPlatform;
  instructions: string | null;
  sendPolicy: SendPolicy | null;
  /** This platform's sendPolicy, else the general one, else draft. */
  effectiveSendPolicy: SendPolicy;
  updatedAt: string | null;
}

/**
 * Everything the owner told the agent, in one read, from general to specific: general instructions,
 * then per platform, then the chats and websites that have their own instructions or send setting.
 * More specific levels refine the general ones. effectiveSendPolicy is already worked out at each level.
 */
export interface InstructionsDto {
  general: GeneralInstructionsDto;
  /** Always all four platforms, with null where nothing was set. */
  platforms: PlatformInstructionsDto[];
  /** Chats with instructions or a send setting. Join on a message's chatId or a job's post.chatId. */
  chats: {
    id: string;
    name: string | null;
    platform: string;
    type: string;
    monitored: boolean;
    instructions: string | null;
    sendPolicy: SendPolicy | null;
    effectiveSendPolicy: SendPolicy;
  }[];
  /** Website sources with instructions or a send setting. Join on a job's sourceId. */
  sources: {
    id: string;
    name: string;
    url: string;
    enabled: boolean;
    instructions: string | null;
    sendPolicy: SendPolicy | null;
    effectiveSendPolicy: SendPolicy;
  }[];
}

export class InstructionsService {
  constructor(private readonly prisma: PrismaClient) {}

  async get(): Promise<InstructionsDto> {
    const [settings, chats, sources] = await Promise.all([
      findPlatformSettings(this.prisma),
      findChatsWithInstructions(this.prisma),
      findSourcesWithInstructions(this.prisma),
    ]);
    const byTarget = new Map(settings.map((setting) => [setting.platform, setting]));
    const generalRow = byTarget.get('general');
    const general: GeneralInstructionsDto = {
      instructions: generalRow?.instructions ?? null,
      sendPolicy: asPolicy(generalRow?.sendPolicy),
      effectiveSendPolicy: asPolicy(generalRow?.sendPolicy) ?? DEFAULT_SEND_POLICY,
      updatedAt: generalRow?.updatedAt.toISOString() ?? null,
    };
    const platforms = PLATFORMS.map((platform): PlatformInstructionsDto => {
      const setting = byTarget.get(platform);
      const sendPolicy = asPolicy(setting?.sendPolicy);
      return {
        platform,
        instructions: setting?.instructions ?? null,
        sendPolicy,
        effectiveSendPolicy: sendPolicy ?? general.effectiveSendPolicy,
        updatedAt: setting?.updatedAt.toISOString() ?? null,
      };
    });
    const platformPolicy = new Map(platforms.map((platform) => [platform.platform, platform.effectiveSendPolicy]));
    const inherited = (platform: InstructionPlatform) => platformPolicy.get(platform) ?? general.effectiveSendPolicy;

    return {
      general,
      platforms,
      chats: chats.map((chat) => {
        const platform = isTelegramJid(chat.jid) ? 'telegram' : 'whatsapp';
        const sendPolicy = asPolicy(chat.sendPolicy);
        return {
          id: chat.id,
          name: chat.name,
          platform,
          type: chat.type,
          monitored: chat.monitored,
          instructions: chat.instructions,
          sendPolicy,
          effectiveSendPolicy: sendPolicy ?? inherited(platform),
        };
      }),
      sources: sources.map((source) => {
        const sendPolicy = asPolicy(source.sendPolicy);
        return { ...source, sendPolicy, effectiveSendPolicy: sendPolicy ?? inherited('web') };
      }),
    };
  }

  /** Saves general or one platform's instructions; sendPolicy stays as it is when undefined. */
  async setPlatform(
    target: InstructionTarget,
    instructions: string | null,
    sendPolicy?: SendPolicy | null,
  ): Promise<{ platform: InstructionTarget; instructions: string | null; sendPolicy: SendPolicy | null; updatedAt: string }> {
    const setting = await upsertPlatformInstructions(this.prisma, target, {
      instructions,
      ...(sendPolicy !== undefined ? { sendPolicy } : {}),
    });
    return { platform: target, instructions: setting.instructions, sendPolicy: asPolicy(setting.sendPolicy), updatedAt: setting.updatedAt.toISOString() };
  }
}
