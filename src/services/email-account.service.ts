import type { Logger } from 'pino';
import { decrypt, encrypt } from '../lib/crypto.js';
import { AppError, notFound } from '../lib/errors.js';
import { mailServerFor } from '../lib/mail-servers.js';
import { isUniqueViolation, type PrismaClient } from '../lib/prisma.js';
import { asPolicy, resolveSendPolicy, sendPolicyTable, type SendPolicy, type SendPolicyTable } from '../lib/send-policy.js';
import {
  countEmailAccounts,
  countInboxJobs,
  createEmailAccount,
  deleteEmailAccount,
  findEmailAccountByAddress,
  findEmailAccountById,
  findEmailAccounts,
  updateEmailAccount,
  type EmailAccount,
} from '../models/email-account.model.js';
import { deleteOpenReplies, deleteUnmatchedReplies, forgetIgnoredReplies } from '../models/email-reply.model.js';
import { findPlatformSettings } from '../models/platform-setting.model.js';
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
  /** Whether its job alert emails are read for new jobs. */
  enabled: boolean;
  /** Whether it is searched for replies to applications. */
  checkReplies: boolean;
  /** With checkReplies: whether answers from hiring services that name no company are read too. On unless turned off. */
  checkUnnamed: boolean;
  passwordSet: true;
  /** The last good read of job alerts, and why the last one failed. */
  lastCheckedAt: string | null;
  lastError: string | null;
  /** The same for the search for replies. */
  repliesCheckedAt: string | null;
  repliesError: string | null;
  /** How the agent should treat jobs from this inbox, in the owner's words. */
  instructions: string | null;
  /** draft | send, or null to follow the Alert emails setting and then the general one. */
  sendPolicy: SendPolicy | null;
  /** This inbox's sendPolicy, else Alert emails', else general, else draft. */
  effectiveSendPolicy: SendPolicy;
  /** Jobs read from this inbox, duplicates left out. Counts only jobs found since inboxes were recorded on jobs. */
  jobCount: number;
  createdAt: string;
  updatedAt: string;
}

/** Stored as one comma-separated, lower-case string (SQLite has no lists). */
export const sendersToText = (senders: readonly string[]): string => senders.join(',');
export const sendersFromText = (text: string): string[] => text.split(',').map((sender) => sender.trim()).filter(Boolean);

function toEmailAccountDto(account: EmailAccount, table: SendPolicyTable, jobCount: number): EmailAccountDto {
  return {
    id: account.id,
    address: account.address,
    host: account.host,
    port: account.port,
    senders: sendersFromText(account.senders),
    enabled: account.enabled,
    checkReplies: account.checkReplies,
    checkUnnamed: account.checkUnnamed,
    passwordSet: true,
    lastCheckedAt: account.lastCheckedAt?.toISOString() ?? null,
    lastError: account.lastError,
    repliesCheckedAt: account.repliesCheckedAt?.toISOString() ?? null,
    repliesError: account.repliesError,
    instructions: account.instructions,
    sendPolicy: asPolicy(account.sendPolicy),
    effectiveSendPolicy: resolveSendPolicy(table, 'email', account.sendPolicy),
    jobCount,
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
  /** The same for the search for replies. */
  onRepliesChange?: (id: string) => void;
}

/**
 * The inboxes job alert emails are read from and replies are looked for in. Owner only: the routes refuse the agent key, and nothing
 * here is offered over MCP. Passwords are encrypted before they are stored and never returned.
 */
export class EmailAccountService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly options: EmailAccountOptions,
  ) {}

  /** Every inbox, and the senders a new inbox gets when none are given (for the add form to show). */
  /** The send settings and job counts the DTOs need, in two queries for any number of inboxes. */
  private async toDtos(accounts: EmailAccount[]): Promise<EmailAccountDto[]> {
    const [settings, counts] = await Promise.all([
      findPlatformSettings(this.prisma),
      countInboxJobs(this.prisma, accounts.map((account) => account.id)),
    ]);
    const table = sendPolicyTable(settings);
    return accounts.map((account) => toEmailAccountDto(account, table, counts.get(account.id) ?? 0));
  }

  private async toDto(account: EmailAccount): Promise<EmailAccountDto> {
    const [dto] = await this.toDtos([account]);
    if (!dto) throw notFound('Inbox');
    return dto;
  }

  /** canCheckUnnamed tells a dashboard that this gateway can, also before the first inbox is added. */
  async list(): Promise<{ items: EmailAccountDto[]; defaultSenders: string[]; canCheckUnnamed: true }> {
    const items = await this.toDtos(await findEmailAccounts(this.prisma));
    return { items, defaultSenders: [...this.options.defaultSenders], canCheckUnnamed: true };
  }

  async get(id: string): Promise<EmailAccountDto> {
    const account = await findEmailAccountById(this.prisma, id);
    if (!account) throw notFound('Inbox');
    return this.toDto(account);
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
        ...(body.checkReplies !== undefined ? { checkReplies: body.checkReplies } : {}),
        ...(body.checkUnnamed !== undefined ? { checkUnnamed: body.checkUnnamed } : {}),
      });
      if (account.enabled) this.options.onChange?.(account.id);
      if (account.checkReplies) this.options.onRepliesChange?.(account.id);
      return await this.toDto(account);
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
      ...(body.checkReplies !== undefined ? { checkReplies: body.checkReplies } : {}),
      ...(body.checkUnnamed !== undefined ? { checkUnnamed: body.checkUnnamed } : {}),
      ...(body.instructions !== undefined ? { instructions: body.instructions } : {}),
      ...(body.sendPolicy !== undefined ? { sendPolicy: body.sendPolicy } : {}),
      ...(reconnects ? { lastError: null, repliesError: null } : {}),
    });
    // Turned off: emails found and not answered yet are no longer the agent's to read.
    if (!account.checkReplies) await deleteOpenReplies(this.prisma, id);
    else if (!account.checkUnnamed) await deleteUnmatchedReplies(this.prisma, id);
    const nowUnnamed = account.checkUnnamed && !current.checkUnnamed;
    // Passed over before, because they named no company.
    if (nowUnnamed) await forgetIgnoredReplies(this.prisma);
    const switchedOn = body.enabled === true && !current.enabled;
    if (account.enabled && (reconnects || switchedOn)) this.options.onChange?.(account.id);
    if (account.checkReplies && (reconnects || nowUnnamed || !current.checkReplies)) this.options.onRepliesChange?.(account.id);
    return this.toDto(account);
  }

  /** Jobs already found through this inbox stay on the Jobs page. */
  async remove(id: string): Promise<void> {
    if (!(await findEmailAccountById(this.prisma, id))) throw notFound('Inbox');
    await deleteOpenReplies(this.prisma, id);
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
