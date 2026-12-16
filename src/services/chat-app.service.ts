import type { Logger } from 'pino';
import { AppError } from '../lib/errors.js';
import type { PrismaClient } from '../lib/prisma.js';
import type { WhatsappAdapter } from '../whatsapp/whatsapp-adapter.js';

export type ChatApp = 'whatsapp' | 'telegram';

/** When each chat app was paused, or null while it is on (or was never paused). */
export type PausedSince = Record<ChatApp, string | null>;

interface PausableTelegram {
  status(): 'off' | 'open' | 'paused';
  pause(): Promise<void>;
  /** False when it could not connect again (stays paused). */
  resume(): Promise<boolean>;
}

/**
 * Pausing and resuming WhatsApp and Telegram from the dashboard. Paused means not reading: the device
 * stays linked (WhatsApp) and the login stays saved (Telegram), and on resume each catches up on what
 * arrived meanwhile. The pause is stored (PlatformSetting.pausedAt), so it survives a restart.
 */
export class ChatAppService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly apps: { whatsapp?: Pick<WhatsappAdapter, 'status' | 'pause' | 'resume'>; telegram?: PausableTelegram | undefined },
    private readonly logger: Logger,
  ) {}

  async pausedSince(): Promise<PausedSince> {
    const rows = await this.prisma.platformSetting.findMany({
      where: { platform: { in: ['whatsapp', 'telegram'] }, pausedAt: { not: null } },
      select: { platform: true, pausedAt: true },
    });
    const since = (app: ChatApp) => rows.find((row) => row.platform === app)?.pausedAt?.toISOString() ?? null;
    return { whatsapp: since('whatsapp'), telegram: since('telegram') };
  }

  /** Stops reading the app. Safe to repeat: pausing a paused app changes nothing. */
  async pause(app: ChatApp): Promise<{ app: ChatApp; status: string; pausedAt: string | null }> {
    if (app === 'whatsapp') {
      const whatsapp = this.apps.whatsapp;
      const status = whatsapp?.status();
      if (!whatsapp || status === 'off') throw new AppError(409, 'CONFLICT', 'WhatsApp is turned off in .env (WHATSAPP_ENABLED=false), so there is nothing to pause.');
      if (status === 'logged_out') throw new AppError(409, 'CONFLICT', 'WhatsApp is not linked. Restart the gateway and scan the new code first.');
      if (status !== 'paused') await whatsapp.pause();
    } else {
      const telegram = this.apps.telegram;
      const status = telegram?.status();
      if (!telegram || status === 'off') throw new AppError(409, 'CONFLICT', 'Telegram is not connected, so there is nothing to pause. Connect it on the Gateway page first.');
      if (status !== 'paused') await telegram.pause();
    }
    const pausedAt = await this.store(app, true);
    this.logger.info({ app }, 'Chat app paused by the owner');
    return { app, status: 'paused', pausedAt };
  }

  /** Reads the app again and catches up on what arrived while it was paused. Safe to repeat. */
  async resume(app: ChatApp): Promise<{ app: ChatApp; status: string; pausedAt: null }> {
    if (app === 'whatsapp') {
      const whatsapp = this.apps.whatsapp;
      if (!whatsapp || whatsapp.status() === 'off') throw new AppError(409, 'CONFLICT', 'WhatsApp is turned off in .env (WHATSAPP_ENABLED=false).');
      try {
        await whatsapp.resume();
      } catch (error) {
        this.logger.error({ err: error }, 'WhatsApp could not resume');
        throw new AppError(503, 'WHATSAPP_UNAVAILABLE', 'WhatsApp could not connect again. Try again, or restart the gateway.');
      }
      await this.store(app, false);
      this.logger.info('WhatsApp resumed by the owner');
      return { app, status: whatsapp.status(), pausedAt: null };
    }
    const telegram = this.apps.telegram;
    if (!telegram) throw new AppError(409, 'CONFLICT', 'Telegram is not set up. Connect it on the Gateway page first.');
    let started: boolean;
    try {
      started = await telegram.resume();
    } catch (error) {
      this.logger.error({ err: error }, 'Telegram could not resume');
      started = false;
    }
    if (!started) {
      throw new AppError(503, 'TELEGRAM_UNAVAILABLE', 'Telegram could not connect again. If its login no longer works, stop the gateway and run npm run telegram:login.');
    }
    await this.store(app, false);
    this.logger.info('Telegram resumed by the owner');
    return { app, status: telegram.status(), pausedAt: null };
  }

  /** Records the pause (keeping an earlier pause time) or clears it. */
  private async store(app: ChatApp, paused: boolean): Promise<string | null> {
    if (!paused) {
      await this.prisma.platformSetting.updateMany({ where: { platform: app }, data: { pausedAt: null } });
      return null;
    }
    const existing = await this.prisma.platformSetting.findUnique({ where: { platform: app }, select: { pausedAt: true } });
    const pausedAt = existing?.pausedAt ?? new Date();
    await this.prisma.platformSetting.upsert({ where: { platform: app }, create: { platform: app, pausedAt }, update: { pausedAt } });
    return pausedAt.toISOString();
  }
}
