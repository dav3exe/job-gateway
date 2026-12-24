import type { Logger } from 'pino';
import { AppError } from '../lib/errors.js';
import type { PrismaClient } from '../lib/prisma.js';
import { RETENTION_CHOICES } from '../lib/retention-choices.js';
import type { JobStatus } from '../schemas/api.schema.js';
import { KEEP_JOB_STATUSES } from '../models/message.model.js';
import type { RetentionResult, RetentionService } from './retention.service.js';

/** Where a new install starts: recent job posts stay searchable, and nothing is kept for ever by default. */
export const NEW_INSTALL_RETENTION_DAYS = 90;
/** A clean-up runs about once a day; the scheduler checks hourly whether one is due. */
export const SWEEP_EVERY_MS = 24 * 60 * 60_000;

const ROW_ID = 'self';

export interface RetentionSweepDto {
  at: string;
  messages: number;
  files: number;
}

export interface RetentionStatusDto {
  /** Days messages are kept; 0 means they are never deleted. */
  days: number;
  /** dashboard: chosen on the dashboard (or the new-install default); env: RETENTION_DAYS, not changed on the dashboard yet. */
  source: 'dashboard' | 'env';
  choices: readonly number[];
  /** Job states whose posts are kept whatever the window. Chats are always kept. */
  keepsJobStatuses: readonly JobStatus[];
  lastSweep: RetentionSweepDto | null;
  /** When the next clean-up is due; null when messages are never deleted. */
  nextSweepAt: string | null;
  running: boolean;
}

/**
 * How long messages are kept, as the owner set it on the dashboard, and the daily clean-up that applies it.
 * Before the owner chooses, an existing gateway follows RETENTION_DAYS from its env file; a new one starts at 90 days.
 */
export class RetentionSettingsService {
  private running: Promise<RetentionResult> | null = null;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly retention: RetentionService,
    private readonly envRetentionDays: number,
    private readonly logger: Logger,
  ) {}

  /** Makes the settings row on a new install (the migration made it for existing ones). Call once at start. */
  async init(): Promise<void> {
    await this.prisma.gatewaySetting.upsert({
      where: { id: ROW_ID },
      create: { id: ROW_ID, retentionDays: this.newInstallDays() },
      update: {},
    });
  }

  async get(now = new Date()): Promise<RetentionStatusDto> {
    const row = await this.prisma.gatewaySetting.findUnique({ where: { id: ROW_ID } });
    // No row yet (GET routes never write): answer as init() will set it.
    const stored = row ? row.retentionDays : this.newInstallDays();
    const days = stored ?? this.envRetentionDays;
    const lastSweep =
      row?.lastSweepAt != null
        ? { at: row.lastSweepAt.toISOString(), messages: row.lastSweepMessages ?? 0, files: row.lastSweepFiles ?? 0 }
        : null;
    return {
      days,
      source: stored === null ? 'env' : 'dashboard',
      choices: RETENTION_CHOICES,
      keepsJobStatuses: KEEP_JOB_STATUSES,
      lastSweep,
      nextSweepAt: days > 0 ? nextSweep(row?.lastSweepAt ?? null, now).toISOString() : null,
      running: this.running !== null,
    };
  }

  /** What saving this window would delete straight away. */
  async preview(days: number): Promise<{ messages: number; files: number }> {
    const result = await this.retention.preview(days);
    return { messages: result.deletedMessages, files: result.deletedFiles };
  }

  /** Saves the window, then applies it at once so the owner sees the result (unless a clean-up is already running). */
  async set(days: number): Promise<RetentionStatusDto> {
    await this.prisma.gatewaySetting.upsert({
      where: { id: ROW_ID },
      create: { id: ROW_ID, retentionDays: days },
      update: { retentionDays: days },
    });
    if (days > 0 && !this.running) await this.sweepNow();
    return this.get();
  }

  /** The owner's Clean now. 409 while a clean-up is already running. */
  async runNow(): Promise<RetentionStatusDto> {
    if (this.running) throw new AppError(409, 'CONFLICT', 'A clean-up is already running.');
    await this.sweepNow({ refuseWhenOff: true });
    return this.get();
  }

  /** For the scheduler: runs a clean-up when one is due. Never throws. */
  async sweepIfDue(now = new Date()): Promise<void> {
    if (this.running) return;
    try {
      const status = await this.get(now);
      if (status.nextSweepAt === null || new Date(status.nextSweepAt) > now) return;
      await this.sweepNow();
    } catch (error) {
      this.logger.error({ err: error }, 'Retention sweep failed');
    }
  }

  /** Marks the clean-up as running before its first await, so two callers can never start one each. */
  private async sweepNow({ refuseWhenOff = false } = {}): Promise<RetentionResult> {
    const run = (async () => {
      const { days } = await this.get();
      if (days <= 0 && refuseWhenOff) {
        throw new AppError(409, 'CONFLICT', 'Messages are set to never be deleted, so there is nothing to clean.');
      }
      const result = await this.retention.sweep(days);
      await this.prisma.gatewaySetting.upsert({
        where: { id: ROW_ID },
        create: { id: ROW_ID, retentionDays: this.newInstallDays(), ...sweepColumns(result) },
        update: sweepColumns(result),
      });
      return result;
    })();
    this.running = run;
    try {
      return await run;
    } finally {
      this.running = null;
    }
  }

  /** A new install follows RETENTION_DAYS if the env file sets it (null), else starts at the default. */
  private newInstallDays(): number | null {
    return this.envRetentionDays > 0 ? null : NEW_INSTALL_RETENTION_DAYS;
  }
}

function sweepColumns(result: RetentionResult) {
  return { lastSweepAt: new Date(), lastSweepMessages: result.deletedMessages, lastSweepFiles: result.deletedFiles };
}

/** A day after the last clean-up; now when there has never been one (or it is overdue). */
function nextSweep(lastSweepAt: Date | null, now: Date): Date {
  if (!lastSweepAt) return now;
  const due = new Date(lastSweepAt.getTime() + SWEEP_EVERY_MS);
  return due > now ? due : now;
}
