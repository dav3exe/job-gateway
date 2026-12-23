import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Logger } from 'pino';
import { AppError, notFound } from '../lib/errors.js';
import type { PrismaClient } from '../lib/prisma.js';
import { gatewayId } from '../models/gateway-identity.model.js';

/** What the gateway shows the owner in its own window (or terminal) while a browser pairs. Never sent over HTTP. */
export interface PairingCode {
  code: string;
  origin: string;
  name: string;
  expiresAt: Date;
}

export interface DashboardDeviceDto {
  id: string;
  name: string;
  origin: string;
  createdAt: string;
  /** Since the gateway last started; kept in memory so using the dashboard never writes to the database. */
  lastUsedAt: string | null;
}

interface Pending {
  id: string;
  code: string;
  origin: string;
  name: string;
  expiresAt: number;
  triesLeft: number;
}

export interface PairingOptions {
  /** Shows the code to the person at this computer. */
  showCode: (code: PairingCode) => void;
  /** Called when the code is used up, expires or is replaced, so the window can stop showing it. */
  clearCode?: () => void;
  now?: () => number;
}

const CODE_TTL_MS = 2 * 60_000;
const TRIES_PER_CODE = 5;
const STARTS_PER_WINDOW = 5;
const START_WINDOW_MS = 10 * 60_000;
/** Prefix so a leaked secret is easy to recognise (and to search for in logs). */
const SECRET_PREFIX = 'jgd_';

export const hashSecret = (secret: string): string => createHash('sha256').update(secret).digest('hex');

/**
 * Pairs browsers with this gateway. The browser asks for a code; the gateway shows it only to the person at
 * this computer; typing it into the browser proves they can see the gateway, and the browser gets its own
 * secret. Only the secret's hash is stored. One pairing runs at a time, each code allows 5 tries for 2 minutes,
 * and at most 5 pairings may start in 10 minutes, so guessing a code is not practical.
 */
export class PairingService {
  private pending: Pending | null = null;
  private starts: number[] = [];
  private readonly lastUsed = new Map<string, Date>();
  private readonly now: () => number;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly logger: Logger,
    private readonly options: PairingOptions,
  ) {
    this.now = options.now ?? Date.now;
  }

  start(origin: string, name: string): { pairingId: string; expiresAt: string } {
    const now = this.now();
    if (this.pending && this.pending.expiresAt > now) {
      throw new AppError(409, 'BUSY', 'Another browser is pairing. Finish that first, or wait two minutes.');
    }
    this.starts = this.starts.filter((at) => at > now - START_WINDOW_MS);
    if (this.starts.length >= STARTS_PER_WINDOW) {
      throw new AppError(429, 'RATE_LIMITED', 'Too many pairing attempts. Try again in a few minutes.');
    }
    this.starts.push(now);
    const pending: Pending = {
      id: randomUUID(),
      code: randomInt(0, 1_000_000).toString().padStart(6, '0'),
      origin,
      name,
      expiresAt: now + CODE_TTL_MS,
      triesLeft: TRIES_PER_CODE,
    };
    this.pending = pending;
    this.options.showCode({ code: pending.code, origin, name, expiresAt: new Date(pending.expiresAt) });
    this.logger.info({ origin, name }, 'Browser pairing started');
    return { pairingId: pending.id, expiresAt: new Date(pending.expiresAt).toISOString() };
  }

  async confirm(pairingId: string, code: string, origin: string): Promise<{ device: DashboardDeviceDto; secret: string; gatewayId: string }> {
    const pending = this.pending;
    if (!pending || pending.id !== pairingId || pending.origin !== origin || pending.expiresAt <= this.now()) {
      throw new AppError(410, 'PAIRING_FAILED', 'This pairing has ended. Start again to get a new code.');
    }
    if (!sameCode(code, pending.code)) {
      pending.triesLeft -= 1;
      if (pending.triesLeft <= 0) this.end();
      this.logger.warn({ origin, triesLeft: pending.triesLeft }, 'Wrong pairing code');
      throw new AppError(400, 'PAIRING_FAILED', pending.triesLeft > 0 ? `Wrong code. ${String(pending.triesLeft)} tries left.` : 'Wrong code. Start again to get a new code.');
    }
    this.end();
    const secret = SECRET_PREFIX + randomBytes(32).toString('base64url');
    const row = await this.prisma.dashboardDevice.create({ data: { name: pending.name, origin, secretHash: hashSecret(secret) } });
    this.logger.info({ deviceId: row.id, origin }, 'Browser paired');
    // The gateway's own id lets the hosted dashboard tell this gateway apart from the user's others.
    return { device: this.toDto(row), secret, gatewayId: await gatewayId(this.prisma) };
  }

  /** The device a secret belongs to, or null. Looked up on every request, so a removed browser stops at once. */
  async deviceFor(secret: string): Promise<string | null> {
    if (!secret.startsWith(SECRET_PREFIX)) return null;
    const row = await this.prisma.dashboardDevice.findUnique({ where: { secretHash: hashSecret(secret) }, select: { id: true } });
    if (!row) return null;
    this.lastUsed.set(row.id, new Date(this.now()));
    return row.id;
  }

  async list(): Promise<DashboardDeviceDto[]> {
    const rows = await this.prisma.dashboardDevice.findMany({ orderBy: { createdAt: 'desc' } });
    return rows.map((row) => this.toDto(row));
  }

  /** Whether this browser shows the website's own notifications. */
  async setPush(id: string, pushOn: boolean): Promise<void> {
    await this.prisma.dashboardDevice.updateMany({ where: { id, pushOn: !pushOn }, data: { pushOn } });
  }

  async remove(id: string): Promise<void> {
    const { count } = await this.prisma.dashboardDevice.deleteMany({ where: { id } });
    if (count === 0) throw notFound('Paired browser');
    this.lastUsed.delete(id);
    this.logger.info({ deviceId: id }, 'Paired browser removed');
  }

  private end(): void {
    this.pending = null;
    this.options.clearCode?.();
  }

  private toDto(row: { id: string; name: string; origin: string; createdAt: Date }): DashboardDeviceDto {
    return { id: row.id, name: row.name, origin: row.origin, createdAt: row.createdAt.toISOString(), lastUsedAt: this.lastUsed.get(row.id)?.toISOString() ?? null };
  }
}

function sameCode(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
