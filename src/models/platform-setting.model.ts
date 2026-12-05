import type { PlatformSetting } from '../generated/prisma/client.js';
import type { PrismaClient } from '../lib/prisma.js';

export function findPlatformSettings(prisma: PrismaClient): Promise<PlatformSetting[]> {
  return prisma.platformSetting.findMany();
}

/** Creates the row the first time; safe to repeat. sendPolicy is left as it is when undefined. */
export function upsertPlatformInstructions(
  prisma: PrismaClient,
  platform: string,
  data: { instructions: string | null; sendPolicy?: string | null },
): Promise<PlatformSetting> {
  return prisma.platformSetting.upsert({
    where: { platform },
    create: { platform, instructions: data.instructions, sendPolicy: data.sendPolicy ?? null },
    update: data,
  });
}

/** Chats and website sources with instructions or their own send setting. Small lists: only rows the owner set. */
export function findChatsWithInstructions(prisma: PrismaClient) {
  return prisma.chat.findMany({
    where: { OR: [{ instructions: { not: null } }, { sendPolicy: { not: null } }] },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    select: { id: true, jid: true, name: true, type: true, monitored: true, instructions: true, sendPolicy: true },
  });
}

export function findSourcesWithInstructions(prisma: PrismaClient) {
  return prisma.source.findMany({
    where: { OR: [{ instructions: { not: null } }, { sendPolicy: { not: null } }] },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    select: { id: true, name: true, url: true, enabled: true, instructions: true, sendPolicy: true },
  });
}
