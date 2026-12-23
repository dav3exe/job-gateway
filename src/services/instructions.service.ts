import type { PrismaClient } from '../lib/prisma.js';
import { WRITING_STANDARD } from '../lib/writing-standard.js';
import type { NoteService } from './note.service.js';
import type { ProfileDto, ProfileNeed, ProfileService } from './profile.service.js';
import { findInboxesWithInstructions } from '../models/email-account.model.js';
import { asPolicy, resolveSendPolicy, sendPolicyTable, type SendPolicy } from '../lib/send-policy.js';
import {
  findChatsWithInstructions,
  findPlatformSettings,
  findSourcesWithInstructions,
  upsertPlatformInstructions,
} from '../models/platform-setting.model.js';
import type { InstructionPlatform, InstructionTarget } from '../schemas/api.schema.js';
import { isTelegramJid } from '../telegram/normalize.js';

const PLATFORMS: InstructionPlatform[] = ['whatsapp', 'telegram', 'web', 'email'];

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
  /**
   * How to write applications and outreach for the owner: the Job Gateway's standard, the same for every owner.
   * The owner's own instructions win where they say something different.
   */
  writing: { version: number; text: string };
  /**
   * Whether the owner's profile (GET /api/profile) is ready to fill in applications from, and what to do about it now.
   * Null where the gateway keeps no profile.
   */
  profile: { done: boolean; missing: ProfileNeed[]; needsCheck: boolean; todo: string | null } | null;
  /**
   * How the owner likes things done, told to this agent or another one. After the owner's instructions, before the
   * guide's defaults. scope: everything, or only whatsapp, telegram or web (job websites).
   */
  notes: { id: string; text: string; scope: string }[];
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
  /**
   * Alert inboxes with instructions or a send setting. Join on a job's post.inboxId. Ids only: inbox addresses
   * are the owner's and are never given to agents.
   */
  inboxes: {
    id: string;
    instructions: string | null;
    sendPolicy: SendPolicy | null;
    effectiveSendPolicy: SendPolicy;
  }[];
}

/** What an agent should do about the profile now, or null when it is ready. */
function profileTodo({ done, missing, needsCheck }: ProfileDto): string | null {
  if (done) return null;
  if (missing.length > 0) {
    return (
      'The owner\'s profile is not finished. Read it with get_profile, fill in the empty fields you know from your own memory of the owner, their chats with you and their CV (update_profile), ' +
      `leave out what you do not know and never guess, then show the owner what you filled in and ask them to check it. Still needed: ${missing.map((need) => (need === 'experience' ? 'a CV or one past job' : need === 'fullName' ? 'full name' : 'email')).join(', ')}.`
    );
  }
  return needsCheck ? 'An agent filled in the owner\'s profile and they have not checked it. Show them what it says, correct what they tell you, and once they say it is correct call confirm_profile with their words.' : null;
}

export class InstructionsService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly profile?: Pick<ProfileService, 'get'>,
    private readonly notes?: Pick<NoteService, 'forAgents'>,
  ) {}

  async get(): Promise<InstructionsDto> {
    const [settings, chats, sources, inboxes, profile, notes] = await Promise.all([
      findPlatformSettings(this.prisma),
      findChatsWithInstructions(this.prisma),
      findSourcesWithInstructions(this.prisma),
      findInboxesWithInstructions(this.prisma),
      this.profile?.get(),
      this.notes?.forAgents(),
    ]);
    const table = sendPolicyTable(settings);
    const byTarget = new Map(settings.map((setting) => [setting.platform, setting]));
    const generalRow = byTarget.get('general');

    return {
      writing: { version: WRITING_STANDARD.version, text: WRITING_STANDARD.text },
      profile: profile ? { done: profile.done, missing: profile.missing, needsCheck: profile.needsCheck, todo: profileTodo(profile) } : null,
      notes: notes ?? [],
      general: {
        instructions: generalRow?.instructions ?? null,
        sendPolicy: asPolicy(generalRow?.sendPolicy),
        effectiveSendPolicy: table.general,
        updatedAt: generalRow?.updatedAt.toISOString() ?? null,
      },
      platforms: PLATFORMS.map((platform): PlatformInstructionsDto => {
        const setting = byTarget.get(platform);
        return {
          platform,
          instructions: setting?.instructions ?? null,
          sendPolicy: asPolicy(setting?.sendPolicy),
          effectiveSendPolicy: table.platforms[platform],
          updatedAt: setting?.updatedAt.toISOString() ?? null,
        };
      }),
      chats: chats.map((chat) => {
        const platform = isTelegramJid(chat.jid) ? 'telegram' : 'whatsapp';
        return {
          id: chat.id,
          name: chat.name,
          platform,
          type: chat.type,
          monitored: chat.monitored,
          instructions: chat.instructions,
          sendPolicy: asPolicy(chat.sendPolicy),
          effectiveSendPolicy: resolveSendPolicy(table, platform, chat.sendPolicy),
        };
      }),
      sources: sources.map((source) => ({
        ...source,
        sendPolicy: asPolicy(source.sendPolicy),
        effectiveSendPolicy: resolveSendPolicy(table, 'web', source.sendPolicy),
      })),
      inboxes: inboxes.map((inbox) => ({
        ...inbox,
        sendPolicy: asPolicy(inbox.sendPolicy),
        effectiveSendPolicy: resolveSendPolicy(table, 'email', inbox.sendPolicy),
      })),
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
