import { ImapFlow, type SearchObject } from 'imapflow';
import { simpleParser } from 'mailparser';
import type { Logger } from 'pino';
import { decrypt, encrypt } from '../lib/crypto.js';
import { safeReason } from '../lib/errors.js';
import type { PrismaClient } from '../lib/prisma.js';
import { createJobBodySchema } from '../schemas/api.schema.js';
import type { JobQueryService } from '../services/job-query.service.js';
import { parseAlertEmail } from './alert-parser.js';

/** AuthState row holding the last email UID already read (encrypted like every AuthState value). */
const CURSOR_ID = 'email:lastUid';
const FIRST_RUN_DAYS = 14;
const MAX_EMAILS_PER_CHECK = 50;

export interface EmailAlertConfig {
  host: string;
  port: number;
  user: string;
  /** An app password (Gmail: Google Account, Security, App passwords), never your normal password. */
  password: string;
  /** Alert senders to read, e.g. jobalerts-noreply@linkedin.com. Other mail is never fetched. */
  senders: string[];
}

/**
 * Reads job alert emails over IMAP and adds each listed job like an agent report (safe to repeat per
 * listing url, reposts become duplicates). Only messages from the configured senders are fetched,
 * with BODY.PEEK, so they stay unread in your inbox. Nothing is sent or deleted.
 */
export class EmailAlertService {
  private lastCheckedAt: Date | null = null;
  private lastError: string | null = null;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly jobs: JobQueryService,
    private readonly config: EmailAlertConfig,
    private readonly encryptionKey: Buffer,
    private readonly logger: Logger,
  ) {}

  private async lastUid(): Promise<number | null> {
    const row = await this.prisma.authState.findUnique({ where: { id: CURSOR_ID } });
    return row ? Number(decrypt(row.value, this.encryptionKey)) : null;
  }

  private async saveLastUid(uid: number): Promise<void> {
    const value = encrypt(String(uid), this.encryptionKey);
    await this.prisma.authState.upsert({ where: { id: CURSOR_ID }, create: { id: CURSOR_ID, value }, update: { value } });
  }

  /** For the health check: when mail was last read, and the last failure (cleared by a good check). */
  status(): { lastCheckedAt: string | null; lastError: string | null } {
    return { lastCheckedAt: this.lastCheckedAt?.toISOString() ?? null, lastError: this.lastError };
  }

  /** One check, remembering its outcome for status(). Errors are recorded and thrown again. */
  async check(): Promise<{ emails: number; listed: number; created: number }> {
    try {
      const stats = await this.readNewAlerts();
      this.lastCheckedAt = new Date();
      this.lastError = null;
      return stats;
    } catch (error) {
      this.lastError = safeReason(error);
      throw error;
    }
  }

  private async readNewAlerts(): Promise<{ emails: number; listed: number; created: number }> {
    const stats = { emails: 0, listed: 0, created: 0 };
    const client = new ImapFlow({
      host: this.config.host,
      port: this.config.port,
      secure: true,
      auth: { user: this.config.user, pass: this.config.password },
      logger: false,
    });
    await client.connect();
    const lock = await client.getMailboxLock('INBOX');
    try {
      const last = await this.lastUid();
      const fromAny: SearchObject[] = this.config.senders.map((from) => ({ from }));
      const query: SearchObject = {
        ...(fromAny.length === 1 ? fromAny[0] : { or: fromAny }),
        ...(last === null ? { since: new Date(Date.now() - FIRST_RUN_DAYS * 86_400_000) } : { uid: `${String(last + 1)}:*` }),
      };
      const found = await client.search(query, { uid: true });
      // "N:*" always matches the newest message even when N is past it, so filter again.
      const uids = (found || []).filter((uid) => last === null || uid > last).sort((a, b) => a - b).slice(0, MAX_EMAILS_PER_CHECK);
      for (const uid of uids) {
        const message = await client.fetchOne(String(uid), { source: true }, { uid: true });
        if (!message || !message.source) continue;
        const mail = await simpleParser(message.source);
        stats.emails += 1;
        const html = typeof mail.html === 'string' ? mail.html : (mail.textAsHtml ?? '');
        for (const job of parseAlertEmail(html)) {
          stats.listed += 1;
          const site = job.site === 'linkedin' ? 'LinkedIn' : 'Indeed';
          const body = createJobBodySchema.parse({
            url: job.url,
            title: job.title,
            description: `${job.title}\n\nFrom a ${site} job alert email${mail.subject ? `: ${mail.subject}` : ''}. Open the link for the full listing.`,
            ...(mail.date ? { postedAt: mail.date.toISOString() } : {}),
          });
          const { created } = await this.jobs.create(body, 'gateway');
          if (created) stats.created += 1;
        }
        await this.saveLastUid(uid);
      }
    } finally {
      lock.release();
      await client.logout();
    }
    if (stats.emails > 0) this.logger.info(stats, 'Job alert emails read');
    return stats;
  }
}
