import type { PrismaClient } from '../lib/prisma.js';
import {
  findChatsWithInstructions,
  findPlatformSettings,
  findSourcesWithInstructions,
  upsertPlatformInstructions,
} from '../models/platform-setting.model.js';
import type { InstructionPlatform } from '../schemas/api.schema.js';
import { isTelegramJid } from '../telegram/normalize.js';

const PLATFORMS: InstructionPlatform[] = ['whatsapp', 'telegram', 'web', 'email'];

export interface PlatformInstructionsDto {
  /** whatsapp | telegram | web (websites agents search) | email (job alert emails) */
  platform: InstructionPlatform;
  instructions: string | null;
  updatedAt: string | null;
}

/**
 * Everything the owner told the agent, in one read: standing instructions per platform, and the
 * chats and websites that have their own. Agents read this before working through messages or jobs.
 */
export interface InstructionsDto {
  /** Always all four platforms, with null where nothing was written. */
  platforms: PlatformInstructionsDto[];
  /** Chats with instructions. Join on a message's chatId or a job's post.chatId. */
  chats: { id: string; name: string | null; platform: string; type: string; monitored: boolean; instructions: string }[];
  /** Website sources with instructions. Join on a job's sourceId. */
  sources: { id: string; name: string; url: string; enabled: boolean; instructions: string }[];
}

export class InstructionsService {
  constructor(private readonly prisma: PrismaClient) {}

  async get(): Promise<InstructionsDto> {
    const [settings, chats, sources] = await Promise.all([
      findPlatformSettings(this.prisma),
      findChatsWithInstructions(this.prisma),
      findSourcesWithInstructions(this.prisma),
    ]);
    const byPlatform = new Map(settings.map((setting) => [setting.platform, setting]));
    return {
      platforms: PLATFORMS.map((platform) => {
        const setting = byPlatform.get(platform);
        return { platform, instructions: setting?.instructions ?? null, updatedAt: setting?.updatedAt.toISOString() ?? null };
      }),
      // The where clause excludes null; the filter narrows the type without a cast.
      chats: chats.flatMap((chat) =>
        chat.instructions === null
          ? []
          : [
              {
                id: chat.id,
                name: chat.name,
                platform: isTelegramJid(chat.jid) ? 'telegram' : 'whatsapp',
                type: chat.type,
                monitored: chat.monitored,
                instructions: chat.instructions,
              },
            ],
      ),
      sources: sources.flatMap((source) =>
        source.instructions === null ? [] : [{ ...source, instructions: source.instructions }],
      ),
    };
  }

  async setPlatform(platform: InstructionPlatform, instructions: string | null): Promise<PlatformInstructionsDto> {
    const setting = await upsertPlatformInstructions(this.prisma, platform, instructions);
    return { platform, instructions: setting.instructions, updatedAt: setting.updatedAt.toISOString() };
  }
}
