import { createHash } from 'node:crypto';
import type { FetchMessageObject, ImapFlow, SearchObject } from 'imapflow';
import { simpleParser } from 'mailparser';
import type { Logger } from 'pino';
import { safeReason } from '../lib/errors.js';
import type { GatewayEvents } from '../lib/events.js';
import { isUniqueViolation, type PrismaClient } from '../lib/prisma.js';
import { domainOf, headTerms, hiringServiceTerms, hiringSystemTerms, isHiringService, isOtherMail, looksLikeAnswer, matchReply, nameTerms, plainWords, type ExpectedReply, type MailHead } from '../lib/reply-match.js';
import { findEmailAccountById, findEmailAccounts, recordEmailAccountCheck, type EmailAccount } from '../models/email-account.model.js';
import { createReply, deleteOldFingerprints, expireReplies, findKnownPlaces, hasFingerprint } from '../models/email-reply.model.js';
import { sendersFromText } from '../services/email-account.service.js';
import { WAIT_DAYS, type ExpectedReplyService } from '../services/expected-reply.service.js';
import { connectInbox } from './imap.js';

const DAY_MS = 86_400_000;
/** How long an email waits for an answer before its text is deleted: long enough for an owner who reads them without an agent. */
const KEEP_TEXT_DAYS = 30;
/** Terms in one search, so the command stays well under what mail servers accept. */
const TERMS_PER_SEARCH = 20;
/** The most new matches looked at in one folder, newest first, and the most opened, per check. The rest wait for the next. */
const MAX_HEADS = 300;
const MAX_OPENED = 40;
/** Enough for the text of any email; a larger one is cut, which only loses its attachments. */
const MAX_SOURCE_BYTES = 2_000_000;
const MAX_TEXT = 6_000;
const MAX_CANDIDATES = 10;

interface Found {
  head: MailHead;
  messageId: string;
  uid: number;
  place: string;
  /** Applications it may answer going by its sender and subject, and those that need its text to tell. */
  jobs: { job: ExpectedReply; match: 'yes' | 'needs_text' }[];
}

const chunks = <T>(items: readonly T[], size: number): T[][] => Array.from({ length: Math.ceil(items.length / size) }, (_, at) => items.slice(at * size, (at + 1) * size));
const anyOf = (terms: SearchObject[]): SearchObject => (terms.length === 1 ? (terms[0] ?? {}) : { or: terms });

const fingerprintOf = (messageId: string, head: MailHead): string =>
  createHash('sha256')
    .update(messageId.trim() ? messageId.trim().toLowerCase() : [head.fromAddress, head.date.toISOString(), head.subject].join('|'))
    .digest('hex');

/** Links become the site they lead to: the agent never needs to open one, and some sign the owner in. */
const withoutLinks = (text: string): string =>
  text.replace(/\bhttps?:\/\/([^\s/?#<>"')\]]+)[^\s<>"')\]]*/gi, (_, host: string) => `[link to ${host.replace(/^.*@/, '')}]`);

/**
 * Looks for employers' replies in the inboxes the owner turned this on for. The mail server does the searching, for the
 * companies the owner applied to, so any other email is never opened or downloaded, unless it comes from
 * a hiring service and the owner has not turned those off (checkUnnamed). Folders are opened read only:
 * emails stay unread, and nothing is sent, moved or deleted. What may be a reply waits for the agent.
 */
export class EmailReplyService {
  private readonly reading = new Set<string>();
  /** Changed on the dashboard while being searched: searched once more afterwards. */
  private readonly again = new Set<string>();

  constructor(
    private readonly prisma: PrismaClient,
    private readonly expected: ExpectedReplyService,
    private readonly encryptionKey: Buffer,
    private readonly logger: Logger,
    private readonly events?: GatewayEvents,
  ) {}

  /** Searches every inbox that checks for replies, one after another. Returns how many emails now wait for the agent. */
  async checkAll(now = new Date()): Promise<number> {
    await expireReplies(this.prisma, new Date(now.getTime() - KEEP_TEXT_DAYS * DAY_MS));
    // A little longer than applications are waited on: an older email cannot match one any more.
    await deleteOldFingerprints(this.prisma, new Date(now.getTime() - (WAIT_DAYS + 7) * DAY_MS));
    let found = 0;
    for (const account of await findEmailAccounts(this.prisma, { checkReplies: true })) found += await this.checkInbox(account);
    return found;
  }

  /** Searches one inbox in the background, right after the owner turned it on or gave it a new password. */
  checkSoon(id: string): void {
    void findEmailAccountById(this.prisma, id)
      .then((account) => (account?.checkReplies ? this.checkInbox(account, true) : undefined))
      .catch((error: unknown) => {
        this.logger.error({ err: error }, 'The check for replies failed');
      });
  }

  /** Never throws: why it failed is kept on the inbox. */
  private async checkInbox(account: EmailAccount, again = false): Promise<number> {
    if (this.reading.has(account.id)) {
      if (again) this.again.add(account.id);
      return 0;
    }
    this.reading.add(account.id);
    try {
      const found = await this.search(account);
      await recordEmailAccountCheck(this.prisma, account.id, { repliesCheckedAt: new Date(), repliesError: null });
      if (found > 0) {
        this.logger.info({ found }, 'Possible replies to applications found');
        this.events?.emit('replies.new', { count: found });
      }
      return found;
    } catch (error) {
      const reason = safeReason(error);
      await recordEmailAccountCheck(this.prisma, account.id, { repliesError: reason }).catch(() => undefined);
      this.logger.error({ inbox: account.address, reason }, 'The check for replies failed');
      return 0;
    } finally {
      this.reading.delete(account.id);
      if (this.again.delete(account.id)) this.checkSoon(account.id);
    }
  }

  /** Protected so a test can point it at its own mail server. */
  protected connect(account: EmailAccount): Promise<ImapFlow> {
    return connectInbox(account, this.encryptionKey);
  }

  private async search(account: EmailAccount): Promise<number> {
    const jobs = await this.expected.forInbox(account);
    // Nobody to hear from: the inbox is not even opened.
    if (jobs.length === 0) return 0;
    const client = await this.connect(account);
    try {
      let found = 0;
      for (const folder of await this.folders(client)) found += await this.searchFolder(client, folder, account, jobs);
      return found;
    } finally {
      await client.logout().catch(() => undefined);
    }
  }

  /** The inbox, and the spam folder where the server says which one that is: replies often land there. */
  private async folders(client: ImapFlow): Promise<string[]> {
    const spam = (await client.list()).find((folder) => folder.specialUse === '\\Junk');
    return ['INBOX', ...(spam ? [spam.path] : [])];
  }

  private async searchFolder(client: ImapFlow, folder: string, account: EmailAccount, jobs: ExpectedReply[]): Promise<number> {
    const lock = await client.getMailboxLock(folder, { readOnly: true });
    try {
      const validity = client.mailbox === false ? '' : String(client.mailbox.uidValidity);
      const placeOf = (uid: number) => `${folder}|${validity}|${String(uid)}`;
      const known = await findKnownPlaces(this.prisma, account.id, folder);
      const uids = (await this.matchingUids(client, jobs, account.checkUnnamed)).filter((uid) => !known.has(placeOf(uid))).sort((a, b) => b - a);
      const mails = await this.readHeads(client, uids.slice(0, MAX_HEADS), placeOf, account, jobs);
      let found = 0;
      // Oldest first, so what waits for the next check is the newest.
      for (const mail of mails.sort((a, b) => a.uid - b.uid).slice(0, MAX_OPENED)) {
        if (await this.open(client, mail, account, jobs)) found += 1;
      }
      return found;
    } finally {
      lock.release();
    }
  }

  /** Emails from the companies or naming them, by sender and subject, and emails from hiring systems that name them inside. */
  private async matchingUids(client: ImapFlow, jobs: ExpectedReply[], unnamed: boolean): Promise<number[]> {
    const since = new Date(Math.min(...jobs.map((job) => job.appliedAt.getTime())) - DAY_MS);
    const uids = new Set<number>();
    const run = async (query: SearchObject): Promise<number[]> => {
      const result = await client.search({ ...query, since }, { uid: true });
      // Nothing back is a refused search, not an empty one: a check that could not look must not count as a good check.
      if (!result) throw new Error('The mail server refused the search.');
      return result;
    };
    const head = headTerms(jobs);
    for (const part of chunks<SearchObject>([...head.from.map((from) => ({ from })), ...head.subject.map((subject) => ({ subject }))], TERMS_PER_SEARCH)) {
      for (const uid of await run(anyOf(part))) uids.add(uid);
    }
    const fromSystems = new Set<number>();
    for (const part of chunks(hiringSystemTerms(), TERMS_PER_SEARCH)) {
      for (const uid of await run(anyOf(part.map((from) => ({ from }))))) if (!uids.has(uid)) fromSystems.add(uid);
    }
    for (const some of chunks([...fromSystems].sort((a, b) => b - a).slice(0, MAX_HEADS), 100)) {
      for (const part of chunks(nameTerms(jobs), TERMS_PER_SEARCH)) {
        for (const uid of await run({ uid: some.join(','), ...anyOf(part.map((text) => ({ text }))) })) uids.add(uid);
      }
    }
    if (unnamed) {
      for (const part of chunks(hiringServiceTerms(), TERMS_PER_SEARCH)) for (const uid of await run(anyOf(part.map((from) => ({ from }))))) uids.add(uid);
    }
    return [...uids];
  }

  private async readHeads(client: ImapFlow, uids: number[], placeOf: (uid: number) => string, account: EmailAccount, jobs: ExpectedReply[]): Promise<Found[]> {
    if (uids.length === 0) return [];
    const messages = await client.fetchAll(uids.join(','), { uid: true, envelope: true, internalDate: true, headers: ['list-unsubscribe'] }, { uid: true });
    // Job alerts have their own reader, and an email the owner sent to themselves is not a reply.
    const skip = new Set([account.address, ...sendersFromText(account.senders)]);
    return messages.flatMap((message) => {
      const head = headOf(message);
      if (!head || skip.has(head.fromAddress) || isOtherMail(head)) return [];
      const matches = jobs.flatMap((job) => {
        const match = matchReply(head, job);
        return match === 'no' ? [] : [{ job, match }];
      });
      const wanted = matches.length > 0 || (account.checkUnnamed && isHiringService(domainOf(head.fromAddress)));
      return wanted ? [{ head, messageId: message.envelope?.messageId ?? '', uid: message.uid, place: placeOf(message.uid), jobs: matches }] : [];
    });
  }

  /**
   * Reads one email that may be a reply and keeps it for the agent, unmatched when it names no company. One that is not
   * leaves only its fingerprint.
   */
  private async open(client: ImapFlow, { head, messageId, uid, place, jobs }: Found, account: EmailAccount, applications: ExpectedReply[]): Promise<boolean> {
    const fingerprint = fingerprintOf(messageId, head);
    // The same email in another folder or inbox.
    if (await hasFingerprint(this.prisma, fingerprint)) return false;
    const message = await client.fetchOne(String(uid), { source: { maxLength: MAX_SOURCE_BYTES } }, { uid: true });
    if (!message || !message.source) return false;
    const mail = await simpleParser(message.source);
    const text = (mail.text ?? '').trim();
    const matches = jobs.filter(({ job, match }) => match === 'yes' || matchReply(head, job, text) === 'yes').map(({ job }) => job);
    // The owner may have turned this off, or removed the inbox, while it was being searched.
    const current = await findEmailAccountById(this.prisma, account.id);
    if (!current?.checkReplies) return false;
    const base = { fingerprint, place, emailAccountId: account.id, receivedAt: head.date };
    try {
      const unmatched = matches.length === 0 && current.checkUnnamed && looksLikeAnswer(head, text);
      if (matches.length === 0 && !unmatched) {
        await createReply(this.prisma, { ...base, state: 'ignored', candidates: [] });
        return false;
      }
      await createReply(this.prisma, {
        ...base,
        state: unmatched ? 'unmatched' : 'waiting',
        fromName: head.fromName.slice(0, 200) || null,
        fromAddress: head.fromAddress.slice(0, 320),
        subject: head.subject.slice(0, 500),
        text: withoutLinks(text).slice(0, MAX_TEXT),
        candidates: likeliestFirst(unmatched ? applications : matches, `${head.subject}\n${text}`).slice(0, MAX_CANDIDATES),
      });
      return true;
    } catch (error) {
      // Two inboxes that receive the same email, searched at the same moment.
      if (isUniqueViolation(error)) return false;
      throw error;
    }
  }
}

function headOf(message: FetchMessageObject): MailHead | null {
  const from = message.envelope?.from?.[0];
  // When the server received it: the Date header is whatever the sender wrote.
  const received = new Date(message.internalDate ?? message.envelope?.date ?? Number.NaN);
  if (!from?.address || Number.isNaN(received.getTime())) return null;
  return {
    fromName: from.name ?? '',
    fromAddress: from.address.toLowerCase(),
    subject: message.envelope?.subject ?? '',
    date: received,
    bulk: /^list-unsubscribe:/im.test(message.headers?.toString('utf8') ?? ''),
  };
}

/** Job ids, those whose title the email mentions first, then the most recent application. */
function likeliestFirst(jobs: ExpectedReply[], text: string): string[] {
  const words = ` ${plainWords(text)} `;
  const mentioned = (job: ExpectedReply) => (job.title && words.includes(` ${plainWords(job.title)} `) ? 1 : 0);
  return [...jobs].sort((a, b) => mentioned(b) - mentioned(a) || b.appliedAt.getTime() - a.appliedAt.getTime()).map((job) => job.jobId);
}
