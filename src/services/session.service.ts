import { AppError } from '../lib/errors.js';
import type { PrismaClient } from '../lib/prisma.js';
import { findLatestReceived } from '../models/message.model.js';
import type { WhatsappAdapter } from '../whatsapp/whatsapp-adapter.js';

export type CapabilityStatus = 'supported' | 'unverified' | 'unsupported';

/** What has been proven against a real account (spike/FINDINGS.md). Update it when that changes. */
export const CAPABILITIES: Record<'individual' | 'group' | 'channel', { status: CapabilityStatus; note: string }> = {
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
};

export class SessionService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly whatsapp: Pick<WhatsappAdapter, 'status' | 'logout'>,
  ) {}

  async health() {
    const latest = await findLatestReceived(this.prisma);
    return {
      status: 'ok' as const,
      whatsapp: this.whatsapp.status(),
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
