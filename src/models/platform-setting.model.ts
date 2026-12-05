import type { PlatformSetting } from '../generated/prisma/client.js';
import type { PrismaClient } from '../lib/prisma.js';

export function findPlatformSettings(prisma: PrismaClient): Promise<PlatformSetting[]> {
  return prisma.platformSetting.findMany();
}

/** Creates the platform's row the first time; safe to repeat. */
export function upsertPlatformInstructions(prisma: PrismaClient, platform: string, instructions: string | null): Promise<PlatformSetting> {
  return prisma.platformSetting.upsert({
    where: { platform },
    create: { platform, instructions },
    update: { instructions },
  });
}

/** Chats and website sources the owner wrote instructions for. Small lists: only rows with text. */
export function findChatsWithInstructions(prisma: PrismaClient) {
  return prisma.chat.findMany({
    where: { instructions: { not: null } },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    select: { id: true, jid: true, name: true, type: true, monitored: true, instructions: true },
  });
}

export function findSourcesWithInstructions(prisma: PrismaClient) {
  return prisma.source.findMany({
    where: { instructions: { not: null } },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    select: { id: true, name: true, url: true, enabled: true, instructions: true },
  });
}
