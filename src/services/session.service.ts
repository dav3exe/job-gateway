import { AppError } from '../lib/errors.js';
import type { PrismaClient } from '../lib/prisma.js';
import { findLatestReceived } from '../models/message.model.js';
import type { WhatsappAdapter } from '../whatsapp/whatsapp-adapter.js';

export type CapabilityStatus = 'supported' | 'unverified' | 'unsupported';

/** What has been proven against a real account (spike/FINDINGS.md). Update it when that changes. */
export const CAPABILITIES: Record<string, { status: CapabilityStatus; note: string }> = {
  individual: {
    status: 'supported',
    note: 'Live, offline catch-up and history verified on 2 Dec 2026.',
  },
  group: {
    status: 'supported',
    note: 'Text and image posts verified from history on 2 Dec 2026. Live group posts not yet observed.',
  },
  channel: {
    status: 'unverified',
    note: 'No channel post has been observed through Baileys 7.0.0. Do not rely on channels.',
  },
  telegram_group: {
    status: 'supported',
    note: 'Catch-up of recent posts verified on 5 Dec 2026. A live post arriving has not been observed yet.',
  },
  telegram_channel: {
    status: 'supported',
    note: 'Catch-up of recent posts verified on 5 Dec 2026. A live post arriving has not been observed yet.',
  },
  telegram_saved: {
    status: 'supported',
    note: 'Your Saved Messages, always watched as forwards and notes. Catch-up verified on 5 Dec 2026. Other DMs are never stored.',
  },
  email_alerts: {
    status: 'unverified',
    note: 'LinkedIn and Indeed alert emails. Tested only on sample emails so far, and off until set up in .env.',
  },
};

/** Status of the optional sources, as the health check reports them. */
export interface OptionalSources {
  telegram?: { status(): 'off' | 'open' };
  emailAlerts?: { status(): EmailAlertStatus };
}

async function countWatchedChats(prisma: PrismaClient): Promise<{ whatsapp: number; telegram: number }> {
  const [all, telegram] = await Promise.all([
    prisma.chat.count({ where: { monitored: true } }),
    prisma.chat.count({ where: { monitored: true, jid: { startsWith: 'tg:' } } }),
  ]);
  return { whatsapp: all - telegram, telegram };
}

export interface EmailAlertStatus {
  lastCheckedAt: string | null;
  lastError: string | null;
}

export class SessionService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly whatsapp: Pick<WhatsappAdapter, 'status' | 'logout'>,
    private readonly optional: OptionalSources = {},
  ) {}

  async health() {
    const latest = await findLatestReceived(this.prisma);
    return {
      status: 'ok' as const,
      whatsapp: this.whatsapp.status(),
      telegram: this.optional.telegram?.status() ?? ('off' as const),
      // How many chats are being watched on each app, for the dashboard's top bar.
      watching: await countWatchedChats(this.prisma),
      emailAlerts: this.optional.emailAlerts
        ? { enabled: true, ...this.optional.emailAlerts.status() }
        : { enabled: false, lastCheckedAt: null, lastError: null },
      lastMessageReceivedAt: latest?.receivedAt.toISOString() ?? null,
    };
  }

  capabilities() {
    return CAPABILITIES;
  }

  /** Unlinks this device from the phone. The gateway stops; linking again needs a new QR scan. */
  async logout(): Promise<{ loggedOut: true }> {
    if (this.whatsapp.status() !== 'open') {
      throw new AppError(503, 'WHATSAPP_UNAVAILABLE', 'WhatsApp is not connected, so the device cannot be unlinked now.');
    }
    await this.whatsapp.logout();
    return { loggedOut: true };
  }
}
