import type { Logger } from 'pino';
import { decrypt, encrypt } from '../lib/crypto.js';
import { AppError, notFound } from '../lib/errors.js';
import { mailServerFor } from '../lib/mail-servers.js';
import { isUniqueViolation, type PrismaClient } from '../lib/prisma.js';
import {
  countEmailAccounts,
  createEmailAccount,
  deleteEmailAccount,
  findEmailAccountByAddress,
  findEmailAccountById,
  findEmailAccounts,
  updateEmailAccount,
  type EmailAccount,
} from '../models/email-account.model.js';
import type { CreateEmailAccountBody, UpdateEmailAccountBody } from '../schemas/api.schema.js';

/** Enough for every inbox a person has; keeps each check short. */
export const MAX_EMAIL_ACCOUNTS = 20;

/** Where the one inbox lived before inboxes were kept in the database (encrypted, like every AuthState value). */
const LEGACY_CURSOR_ID = 'email:lastUid';

/** An inbox as the owner's dashboard sees it. The password is never included, only that one is saved. */
export interface EmailAccountDto {
  id: string;
  address: string;
  host: string;
  port: number;
  senders: string[];
  enabled: boolean;
  passwordSet: true;
  lastCheckedAt: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Stored as one comma-separated, lower-case string (SQLite has no lists). */
export const sendersToText = (senders: readonly string[]): string => senders.join(',');
export const sendersFromText = (text: string): string[] => text.split(',').map((sender) => sender.trim()).filter(Boolean);

function toEmailAccountDto(account: EmailAccount): EmailAccountDto {
  return {
    id: account.id,
    address: account.address,
    host: account.host,
    port: account.port,
    senders: sendersFromText(account.senders),
    enabled: account.enabled,
    passwordSet: true,
    lastCheckedAt: account.lastCheckedAt?.toISOString() ?? null,
    lastError: account.lastError,
    createdAt: account.createdAt.toISOString(),
    updatedAt: account.updatedAt.toISOString(),
  };
}

export interface EmailAccountOptions {
  encryptionKey: Buffer;
  /** Used when an inbox is added without its own senders (EMAIL_ALERT_SENDERS). */
  defaultSenders: readonly string[];
  /** Called after an inbox is added, switched on, or given a new password or server, to check it soon. */
  onChange?: (id: string) => void;
}

/**
 * The inboxes job alert emails are read from. Owner only: the routes refuse the agent key, and nothing
 * here is offered over MCP. Passwords are encrypted before they are stored and never returned.
 */
export class EmailAccountService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly options: EmailAccountOptions,
  ) {}

  /** Every inbox, and the senders a new inbox gets when none are given (for the add form to show). */
  async list(): Promise<{ items: EmailAccountDto[]; defaultSenders: string[] }> {
    const items = (await findEmailAccounts(this.prisma)).map(toEmailAccountDto);
    return { items, defaultSenders: [...this.options.defaultSenders] };
  }

  async get(id: string): Promise<EmailAccountDto> {
    const account = await findEmailAccountById(this.prisma, id);
    if (!account) throw notFound('Inbox');
    return toEmailAccountDto(account);
  }

  async create(body: CreateEmailAccountBody): Promise<EmailAccountDto> {
    if ((await countEmailAccounts(this.prisma)) >= MAX_EMAIL_ACCOUNTS) {
      throw new AppError(409, 'CONFLICT', `You can add up to ${String(MAX_EMAIL_ACCOUNTS)} inboxes. Remove one first.`);
    }
    const senders = body.senders ?? this.options.defaultSenders;
    if (senders.length === 0) throw new AppError(400, 'VALIDATION_ERROR', 'Add at least one sender.');
    // The server comes from the request, or else from the address (Gmail, Yahoo); never a guess.
    const known = mailServerFor(body.address);
    const host = body.host ?? known?.host;
    if (!host) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Enter the mail server (IMAP) for this address. Your email provider lists it; the port is usually 993.');
    }
    const port = body.port ?? (body.host === undefined ? known?.port : undefined) ?? 993;
    try {
      const account = await createEmailAccount(this.prisma, {
        address: body.address,
        password: encrypt(body.password, this.options.encryptionKey),
        senders: sendersToText(senders),
        host,
        port,
        ...(body.enabled !== undefined ? { enabled: body.enabled } : {}),
      });
      if (account.enabled) this.options.onChange?.(account.id);
      return toEmailAccountDto(account);
    } catch (error) {
      if (isUniqueViolation(error)) throw new AppError(409, 'CONFLICT', 'That inbox is already on the list.');
      throw error;
    }
  }

  async update(id: string, body: UpdateEmailAccountBody): Promise<EmailAccountDto> {
    const current = await findEmailAccountById(this.prisma, id);
    if (!current) throw notFound('Inbox');
    // A new password or server gets a fresh chance: the old failure no longer says anything. The dashboard
    // always sends the server, so only a real change counts.
    const reconnects =
      body.password !== undefined || (body.host !== undefined && body.host !== current.host) || (body.port !== undefined && body.port !== current.port);
    const account = await updateEmailAccount(this.prisma, id, {
      ...(body.password !== undefined ? { password: encrypt(body.password, this.options.encryptionKey) } : {}),
      ...(body.host !== undefined ? { host: body.host } : {}),
      ...(body.port !== undefined ? { port: body.port } : {}),
      ...(body.senders !== undefined ? { senders: sendersToText(body.senders) } : {}),
      ...(body.enabled !== undefined ? { enabled: body.enabled } : {}),
      ...(reconnects ? { lastError: null } : {}),
    });
    const switchedOn = body.enabled === true && !current.enabled;
    if (account.enabled && (reconnects || switchedOn)) this.options.onChange?.(account.id);
    return toEmailAccountDto(account);
  }

  /** Jobs already found through this inbox stay on the Jobs page. */
  async remove(id: string): Promise<void> {
    if (!(await findEmailAccountById(this.prisma, id))) throw notFound('Inbox');
    await deleteEmailAccount(this.prisma, id);
  }

  /**
   * Copies the inbox set in .env (EMAIL_IMAP_USER and EMAIL_IMAP_PASSWORD) into the database once, with
   * the read position the single-inbox gateway kept, so its mail is not read again. After that the
   * dashboard is where it is changed: a later .env edit does not overwrite it. Returns whether it copied.
   */
  async importFromEnv(
    config: { host: string; port: number; user: string; password: string; senders: readonly string[] },
    logger: Logger,
  ): Promise<boolean> {
    const address = config.user.trim().toLowerCase();
    if (!address || !config.password) return false;
    if (await findEmailAccountByAddress(this.prisma, address)) return false;
    const legacy = await this.prisma.authState.findUnique({ where: { id: LEGACY_CURSOR_ID } });
    let lastUid: number | null = null;
    if (legacy) {
      try {
        const value = Number(decrypt(legacy.value, this.options.encryptionKey));
        lastUid = Number.isInteger(value) && value > 0 ? value : null;
      } catch {
        // Unreadable (the key changed): start again with the 14-day look-back. Jobs are not added twice.
        lastUid = null;
      }
    }
    try {
      await this.prisma.$transaction([
        this.prisma.emailAccount.create({
          data: {
            address,
            host: config.host,
            port: config.port,
            password: encrypt(config.password, this.options.encryptionKey),
            senders: sendersToText([...new Set(config.senders.map((sender) => sender.toLowerCase()))]),
            lastUid,
          },
        }),
        this.prisma.authState.deleteMany({ where: { id: LEGACY_CURSOR_ID } }),
      ]);
    } catch (error) {
      // Two starts at once: the other one copied it.
      if (isUniqueViolation(error)) return false;
      throw error;
    }
    logger.info({ inbox: address, keptReadPosition: lastUid !== null }, 'Copied the alert email inbox from .env');
    return true;
  }
}
