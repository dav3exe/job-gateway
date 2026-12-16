import { qrSvg } from '../lib/qr-svg.js';
import type { AgentPresence } from '../lib/agent-presence.js';
import { AppError } from '../lib/errors.js';
import type { PrismaClient } from '../lib/prisma.js';
import { existingGatewayId } from '../models/gateway-identity.model.js';
import { findLatestReceived } from '../models/message.model.js';
import type { WhatsappAdapter } from '../whatsapp/whatsapp-adapter.js';
import type { ChatAppService } from './chat-app.service.js';

export type CapabilityStatus = 'supported' | 'unverified' | 'unsupported';

/** What has been proven against a real account (docs/spike-findings.md). Update it when that changes. */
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
    status: 'supported',
    note:
      'Verified on 6 Dec 2026: two Gmail inboxes read, and 177 jobs taken from real LinkedIn alert emails. The HR Hub and Indeed alerts are tested only on sample emails so far. Add inboxes on the Sources page.',
  },
};

/** Status of the optional sources, as the health check reports them. */
export interface OptionalSources {
  telegram?: { status(): 'off' | 'open' | 'paused' };
  emailAlerts?: { status(): Promise<EmailAlertStatus> };
}

async function countWatchedChats(prisma: PrismaClient): Promise<{ whatsapp: number; telegram: number }> {
  const [all, telegram] = await Promise.all([
    prisma.chat.count({ where: { monitored: true } }),
    prisma.chat.count({ where: { monitored: true, jid: { startsWith: 'tg:' } } }),
  ]);
  return { whatsapp: all - telegram, telegram };
}

/** Across the inboxes that are on. No addresses: agents can read the health check. */
export interface EmailAlertStatus {
  /** The most recent good check of any inbox. */
  lastCheckedAt: string | null;
  /** The last failure of the first failing inbox, if any. */
  lastError: string | null;
  /** Inboxes that are on. */
  inboxes: number;
  /** How many of them failed their last check. */
  failing: number;
}

export class SessionService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly whatsapp: Pick<WhatsappAdapter, 'status' | 'logout' | 'pendingLinkCode'>,
    private readonly optional: OptionalSources = {},
    private readonly presence?: AgentPresence,
    private readonly chatApps?: Pick<ChatAppService, 'pausedSince'>,
  ) {}

  async health() {
    const latest = await findLatestReceived(this.prisma);
    return {
      status: 'ok' as const,
      // This gateway's own id (not a secret), so a paired browser can tell which of its owner's gateways it reached.
      // Made at start-up; null only before the first start of a gateway with this change.
      gatewayId: await existingGatewayId(this.prisma),
      whatsapp: this.whatsapp.status(),
      telegram: this.optional.telegram?.status() ?? ('off' as const),
      // When the owner paused each chat app on the dashboard (whatsapp or telegram is then "paused"), else null.
      pausedAt: (await this.chatApps?.pausedSince()) ?? { whatsapp: null, telegram: null },
      // How many chats are being watched on each app, for the dashboard's top bar.
      watching: await countWatchedChats(this.prisma),
      emailAlerts: await this.emailAlertHealth(),
      lastMessageReceivedAt: latest?.receivedAt.toISOString() ?? null,
      // Open event streams (an agent's watcher holds one), so the dashboard can say whether an agent is listening.
      agents: this.presence?.snapshot() ?? { listening: 0, agentKey: 0, since: null, lastLeftAt: null, working: false, lastActivityAt: null },
    };
  }

  /** On when at least one inbox is on. */
  private async emailAlertHealth() {
    const status = this.optional.emailAlerts ? await this.optional.emailAlerts.status() : null;
    return status && status.inboxes > 0
      ? { enabled: true, ...status }
      : { enabled: false, lastCheckedAt: null, lastError: null, inboxes: 0, failing: 0 };
  }

  /** The WhatsApp QR code to scan, drawn as SVG, while one is waiting. Owner only; never stored or logged. */
  linkCode(): { status: string; svg: string | null; issuedAt: string | null } {
    const pending = this.whatsapp.status() === 'open' ? null : (this.whatsapp.pendingLinkCode?.() ?? null);
    return { status: this.whatsapp.status(), svg: pending ? qrSvg(pending.code) : null, issuedAt: pending?.issuedAt.toISOString() ?? null };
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
