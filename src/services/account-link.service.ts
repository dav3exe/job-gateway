import type { Logger } from 'pino';
import { z } from 'zod';
import { readAccountLinkToken, WEBSITE_PUBLIC_KEYS, type AccountLinkClaims } from '../lib/account-link-token.js';
import { AppError, safeReason } from '../lib/errors.js';
import type { PrismaClient } from '../lib/prisma.js';
import { gatewayId } from '../models/gateway-identity.model.js';

/**
 * linked: the agent may work. never: no one has signed in yet. expired: the website could not be reached for a
 * week. removed: the website said the account, or this gateway in it, is gone.
 */
export type AccountLinkReason = 'linked' | 'never' | 'expired' | 'removed';

export interface AccountLinkDto {
  /** False when the gateway runs from its code: the agent then needs no account. */
  required: boolean;
  linked: boolean;
  reason: AccountLinkReason;
  /** Until when the agent may work without the gateway reaching the website again. */
  expiresAt: string | null;
}

export const NO_ACCOUNT_NEEDED: AccountLinkDto = { required: false, linked: false, reason: 'never', expiresAt: null };

export interface AccountLinkOptions {
  /** The website's origin, which renews the token. */
  websiteUrl: string;
  publicKeys?: readonly string[];
  fetch?: typeof fetch;
  now?: () => number;
}

const DAY_MS = 24 * 60 * 60_000;
/** Renewals spread over this long after the day is up, so gateways do not all ask at once. */
const SPREAD_MS = 3 * 60 * 60_000;
const RENEW_TIMEOUT_MS = 15_000;

const renewedSchema = z.object({ data: z.object({ token: z.string() }) });
const refusedSchema = z.object({ code: z.literal('LINK_REMOVED') });

/**
 * Whether the owner signed in on the website, which lets their agent work (docs/plans/mobile.md, M1-A). The
 * website's signed token is brought by the owner's signed-in browser, kept in the database and renewed about once a
 * day. Kept in memory too, so checking it on every agent request costs no query.
 */
export class AccountLinkService {
  private token: string | null = null;
  private claims: AccountLinkClaims | null = null;
  private removed = false;
  private renewing = false;
  private readonly now: () => number;
  private readonly keys: readonly string[];

  constructor(
    private readonly prisma: PrismaClient,
    private readonly logger: Logger,
    private readonly options: AccountLinkOptions,
  ) {
    this.now = options.now ?? Date.now;
    this.keys = options.publicKeys ?? WEBSITE_PUBLIC_KEYS;
  }

  /** Reads the saved link once, at start. */
  async init(): Promise<void> {
    const row = await this.prisma.accountLink.findUnique({ where: { id: 'self' } });
    if (!row) return;
    const claims = row.token ? readAccountLinkToken(row.token, this.keys) : null;
    // A token for another gateway id (a copied database) is no link of this one's.
    if (row.token && claims && claims.gatewayId === (await gatewayId(this.prisma))) this.remember(row.token, claims);
    else this.removed = row.token === null;
  }

  state(): AccountLinkDto {
    const expiresAt = this.claims?.expiresAt ?? null;
    const linked = expiresAt !== null && expiresAt.getTime() > this.now();
    const reason = linked ? 'linked' : expiresAt ? 'expired' : this.removed ? 'removed' : 'never';
    return { required: true, linked, reason, expiresAt: expiresAt?.toISOString() ?? null };
  }

  /** The running token and whose it is, for what else the website takes it for (DailyCountsService); null while not linked. */
  current(): { token: string; gatewayId: string } | null {
    return this.token && this.claims && this.state().linked ? { token: this.token, gatewayId: this.claims.gatewayId } : null;
  }

  /** The token the owner's browser brought. Only one signed by the website, for this gateway, still running. */
  async set(token: string): Promise<AccountLinkDto> {
    await this.accept(token);
    this.logger.info('Linked to the owner\'s account');
    return this.state();
  }

  /**
   * Asks the website for a fresh token when the current one is a day old. Only a clear "removed" unlinks: while
   * the website is down, over its limits or unreachable, the agent works on until the token runs out.
   */
  async renewIfDue(): Promise<void> {
    if (!this.token || !this.claims || this.renewing) return;
    if (this.now() < this.claims.issuedAt.getTime() + DAY_MS + spread(this.claims.gatewayId)) return;
    this.renewing = true;
    const asked = this.token;
    try {
      const response = await (this.options.fetch ?? fetch)(`${this.options.websiteUrl}/api/account-links/renew`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${asked}` },
        signal: AbortSignal.timeout(RENEW_TIMEOUT_MS),
      });
      const body: unknown = await response.json().catch(() => null);
      // The owner signed in again while we waited: that token stands, whatever this answer says.
      if (this.token !== asked) return;
      if (response.ok) {
        await this.accept(renewedSchema.parse(body).data.token);
      } else if (response.status === 410 && refusedSchema.safeParse(body).success) {
        await this.forget();
      } else {
        this.logger.warn({ status: response.status, until: this.claims.expiresAt }, 'The account link could not be renewed; trying again in an hour');
      }
    } catch (error) {
      this.logger.warn({ reason: safeReason(error) }, 'The account link could not be renewed; trying again in an hour');
    } finally {
      this.renewing = false;
    }
  }

  private async accept(token: string): Promise<void> {
    const claims = readAccountLinkToken(token, this.keys);
    if (!claims || claims.gatewayId !== (await gatewayId(this.prisma)) || claims.expiresAt.getTime() <= this.now()) {
      throw new AppError(400, 'VALIDATION_ERROR', 'This account link is not for this gateway, or has run out. Reload the dashboard to get a new one.');
    }
    await this.save(token);
    this.remember(token, claims);
  }

  private async forget(): Promise<void> {
    await this.save(null);
    this.token = null;
    this.claims = null;
    this.removed = true;
    this.logger.warn('This gateway was removed from the account; the agent waits for the owner to sign in again');
  }

  private remember(token: string, claims: AccountLinkClaims): void {
    this.token = token;
    this.claims = claims;
    this.removed = false;
  }

  private async save(token: string | null): Promise<void> {
    await this.prisma.accountLink.upsert({ where: { id: 'self' }, create: { token }, update: { token } });
  }
}

/** The same wait every day for one gateway, different between gateways: its id is a random UUID. */
function spread(id: string): number {
  return (Number.parseInt(id.slice(-6), 16) / 0x1000000) * SPREAD_MS;
}
