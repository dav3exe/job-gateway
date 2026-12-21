import type { DbClient } from '@/lib/db';
import type { WebsiteInstructionTarget } from '@/schemas/website-store.schema';
import { asPolicy, resolveSendPolicy, sendPolicyTable, type SendPolicy, type SendPolicyTable } from '@/shared/send-policy';
import { WRITING_STANDARD } from '@/shared/writing-standard';
import { MAX_SOURCES } from './website-sources.service';

const PLATFORMS = ['whatsapp', 'telegram', 'web', 'email'] as const;

const levels = (db: DbClient, userId: string) => db.websiteInstruction.findMany({ where: { userId } });

/** The general and website send settings, read once per request. */
export async function sendPolicies(db: DbClient, userId: string): Promise<SendPolicyTable> {
  return sendPolicyTable((await levels(db, userId)).map(({ target, sendPolicy }) => ({ platform: target, sendPolicy })));
}

/** The gateway's InstructionsDto, with no chats and no inboxes: those exist only on a gateway. */
export async function getInstructions(db: DbClient, userId: string) {
  const [rows, sources] = await Promise.all([
    levels(db, userId),
    db.websiteSource.findMany({
      where: { userId, OR: [{ instructions: { not: null } }, { sendPolicy: { not: null } }] },
      select: { id: true, name: true, url: true, enabled: true, instructions: true, sendPolicy: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take: MAX_SOURCES,
    }),
  ]);
  const table = sendPolicyTable(rows.map(({ target, sendPolicy }) => ({ platform: target, sendPolicy })));
  const level = (target: string) => {
    const row = rows.find((item) => item.target === target);
    return { instructions: row?.instructions ?? null, sendPolicy: asPolicy(row?.sendPolicy), updatedAt: row?.updatedAt.toISOString() ?? null };
  };
  return {
    writing: { version: WRITING_STANDARD.version, text: WRITING_STANDARD.text },
    general: { ...level('general'), effectiveSendPolicy: table.general },
    platforms: PLATFORMS.map((platform) => ({ platform, ...level(platform), effectiveSendPolicy: table.platforms[platform] })),
    chats: [],
    sources: sources.map((source) => ({
      ...source,
      sendPolicy: asPolicy(source.sendPolicy),
      effectiveSendPolicy: resolveSendPolicy(table, 'web', source.sendPolicy),
    })),
    inboxes: [],
  };
}

/** Owner only. sendPolicy stays as it is when undefined; null clears it. */
export async function setInstructions(db: DbClient, userId: string, target: WebsiteInstructionTarget, instructions: string | null, sendPolicy?: SendPolicy | null) {
  const row = await db.websiteInstruction.upsert({
    where: { userId_target: { userId, target } },
    create: { userId, target, instructions, sendPolicy },
    update: { instructions, sendPolicy },
  });
  return { platform: target, instructions: row.instructions, sendPolicy: asPolicy(row.sendPolicy), updatedAt: row.updatedAt.toISOString() };
}
