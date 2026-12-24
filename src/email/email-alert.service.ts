import type { ImapFlow, SearchObject } from 'imapflow';
import { simpleParser } from 'mailparser';
import type { Logger } from 'pino';
import { safeReason } from '../lib/errors.js';
import type { PrismaClient } from '../lib/prisma.js';
import { findEmailAccountById, findEmailAccounts, recordEmailAccountCheck, type EmailAccount } from '../models/email-account.model.js';
import { createJobBodySchema } from '../schemas/api.schema.js';
import { sendersFromText } from '../services/email-account.service.js';
import type { JobQueryService } from '../services/job-query.service.js';
import type { EmailAlertStatus } from '../services/session.service.js';
import { type AlertJob, parseAlertEmail } from './alert-parser.js';
import { connectInbox } from './imap.js';

/** Where a job came from, as said at the end of its description ("From a LinkedIn job alert email: ..."). */
const EMAIL_KINDS: Record<AlertJob['site'], string> = {
  linkedin: 'a LinkedIn job alert email',
  indeed: 'an Indeed job alert email',
  hrhub: 'a new job email from The HR Hub (My Feed)',
};

const FIRST_RUN_DAYS = 14;
const MAX_EMAILS_PER_CHECK = 50;

export interface InboxCheckStats {
  emails: number;
  listed: number;
  created: number;
}

/**
 * Reads job alert emails over IMAP from every inbox that is switched on (EmailAccount rows, added on
 * the dashboard) and adds each listed job like an agent report (safe to repeat per listing url,
 * reposts become duplicates). In each inbox only messages from that inbox's senders are fetched, with
 * BODY.PEEK, so they stay unread. Nothing is sent or deleted. Each inbox keeps its own read position and
 * last error, and one failing inbox does not stop the others. Inboxes are read from the database on every
 * check, so one added on the dashboard is picked up without a restart.
 */
export class EmailAlertService {
  /** Inboxes being read right now, so a timer tick and a dashboard change never read one twice at once. */
  private readonly reading = new Set<string>();
  /**
   * Inboxes changed on the dashboard (a new password, say) while they were being read: the read in
   * progress used the old settings, so each is read once more as soon as it finishes.
   */
  private readonly again = new Set<string>();

  constructor(
    private readonly prisma: PrismaClient,
    private readonly jobs: JobQueryService,
    private readonly encryptionKey: Buffer,
    private readonly logger: Logger,
  ) {}

  /** For the health check, which agents can read too: counts and the last failure, never an address. */
  async status(): Promise<EmailAlertStatus> {
    const all = await findEmailAccounts(this.prisma);
    const accounts = all.filter((account) => account.enabled);
    const checked = accounts.map((account) => account.lastCheckedAt).filter((at): at is Date => at !== null);
    const latest = checked.length > 0 ? new Date(Math.max(...checked.map((at) => at.getTime()))) : null;
    // An inbox used only to look for replies can fail too, and the owner should hear of it.
    const failing = all.flatMap((account) => (account.enabled ? account.lastError : null) ?? (account.checkReplies ? account.repliesError : null) ?? []);
    return {
      lastCheckedAt: latest?.toISOString() ?? null,
      lastError: failing[0] ?? null,
      inboxes: accounts.length,
      failing: failing.length,
    };
  }

  /** One check of every inbox that is on, one after another. Failures are recorded per inbox, not thrown. */
  async checkAll(): Promise<InboxCheckStats> {
    const total: InboxCheckStats = { emails: 0, listed: 0, created: 0 };
    for (const account of await findEmailAccounts(this.prisma, { enabled: true })) {
      const stats = await this.checkInbox(account);
      total.emails += stats.emails;
      total.listed += stats.listed;
      total.created += stats.created;
    }
    return total;
  }

  /**
   * Checks one inbox in the background, for example right after it was added or given a new password on
   * the dashboard. If it is being read right now, it is read again once that read finishes.
   */
  checkSoon(id: string): void {
    void findEmailAccountById(this.prisma, id)
      .then((account) => (account?.enabled ? this.checkInbox(account, { again: true }) : undefined))
      .catch((error: unknown) => {
        this.logger.error({ err: error }, 'Job alert email check failed');
      });
  }

  /**
   * Reads one inbox and records the outcome on it. Never throws: the error is stored as lastError.
   * again: when the inbox is being read already, read it once more afterwards instead of skipping it.
   */
  private async checkInbox(account: EmailAccount, { again = false }: { again?: boolean } = {}): Promise<InboxCheckStats> {
    const empty: InboxCheckStats = { emails: 0, listed: 0, created: 0 };
    if (this.reading.has(account.id)) {
      if (again) this.again.add(account.id);
      return empty;
    }
    this.reading.add(account.id);
    try {
      const stats = await this.readInbox(account);
      await recordEmailAccountCheck(this.prisma, account.id, { lastCheckedAt: new Date(), lastError: null });
      if (stats.emails > 0) this.logger.info({ inbox: account.address, ...stats }, 'Job alert emails read');
      return stats;
    } catch (error) {
      const reason = safeReason(error);
      await recordEmailAccountCheck(this.prisma, account.id, { lastError: reason }).catch(() => undefined);
      this.logger.error({ inbox: account.address, reason }, 'Job alert email check failed');
      return empty;
    } finally {
      this.reading.delete(account.id);
      if (this.again.delete(account.id)) this.checkSoon(account.id);
    }
  }

  /** Protected so a test can point it at its own mail server. */
  protected connect(account: EmailAccount): Promise<ImapFlow> {
    return connectInbox(account, this.encryptionKey);
  }

  /** Protected so a test can stand in for the IMAP read. */
  protected async readInbox(account: EmailAccount): Promise<InboxCheckStats> {
    const stats: InboxCheckStats = { emails: 0, listed: 0, created: 0 };
    const senders = sendersFromText(account.senders);
    if (senders.length === 0) return stats;
    const client = await this.connect(account);
    const lock = await client.getMailboxLock('INBOX');
    try {
      let last = account.lastUid;
      // Uids only count within one UIDVALIDITY (as the reply reader keys its places). A new one means the mailbox was
      // rebuilt and every uid may be at or below lastUid, so start again from the look back; job links stop repeats.
      const validity = client.mailbox === false ? null : String(client.mailbox.uidValidity);
      if (validity !== null && validity !== account.lastUidValidity) {
        // A row from before lastUidValidity was kept only learns the number and keeps its place.
        const rebuilt = account.lastUidValidity !== null;
        if (rebuilt) last = null;
        await recordEmailAccountCheck(this.prisma, account.id, { lastUidValidity: validity, ...(rebuilt ? { lastUid: null } : {}) });
      }
      const fromAny: SearchObject[] = senders.map((from) => ({ from }));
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
        const subject = mail.subject ?? '';
        for (const job of parseAlertEmail({ html, text: mail.text ?? '', subject })) {
          stats.listed += 1;
          const from = `From ${EMAIL_KINDS[job.site]}${subject ? `: ${subject}` : ''}. Open the link for the full listing.`;
          const body = createJobBodySchema.parse({
            url: job.url,
            title: job.title,
            description: `${job.description ?? job.title}\n\n${from}`.slice(0, 20_000),
            ...(mail.date ? { postedAt: mail.date.toISOString() } : {}),
          });
          const { created } = await this.jobs.create(body, 'gateway', { emailAccountId: account.id });
          if (created) stats.created += 1;
        }
        await recordEmailAccountCheck(this.prisma, account.id, { lastUid: uid });
      }
    } finally {
      lock.release();
      await client.logout();
    }
    return stats;
  }
}
