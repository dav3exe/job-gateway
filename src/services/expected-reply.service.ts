import { z } from 'zod';
import { AppError, notFound } from '../lib/errors.js';
import type { PrismaClient } from '../lib/prisma.js';
import { companyDomain, type ExpectedReply } from '../lib/reply-match.js';
import { findEmailAccounts, type EmailAccount } from '../models/email-account.model.js';
import { forgetIgnoredReplies } from '../models/email-reply.model.js';
import { findJobById, findJobsAwaitingReply, updateJob, type JobWithMessage } from '../models/job.model.js';
import type { SetReplyCluesBody } from '../schemas/api.schema.js';
import { sendersFromText } from './email-account.service.js';

/** After this long without an answer, the owner has most likely heard nothing at all. */
export const WAIT_DAYS = 120;
const DAY_MS = 86_400_000;
/** As many as set_reply_clues takes. */
const MAX_CLUES = 10;

/**
 * Where a reply to one application is looked for: applied_inbox (the one the owner applied with), every_inbox (it is
 * not known which), not_checked (that inbox does not check for replies) or not_added (it is not one of the inboxes).
 */
export type ReplySearch = 'applied_inbox' | 'every_inbox' | 'not_checked' | 'not_added';

/** One application the owner is waiting to hear about, for their Sources page. */
export interface ExpectedReplyDto {
  jobId: string;
  /** Null when nobody has said which company it is yet. */
  company: string | null;
  title: string | null;
  appliedAt: string;
  appliedWith: string | null;
  search: ReplySearch;
}

export interface ReplyCluesDto {
  jobId: string;
  appliedWith: string | null;
  replyClues: string[];
}

type Expected = ExpectedReply & { appliedWith: string | null };

const cluesSchema = z.array(z.string()).catch([]);
const fieldsSchema = z.array(z.object({ label: z.string(), value: z.string() })).catch([]);
const emailSchema = z.email();

/** The applicant's own email field, and not a referee's or a manager's. */
const OWN_EMAIL_LABEL = /^(?:your |my |personal |contact |primary |applicant(?:'s)? |candidate(?:'s)? )?e-?mail(?: address| id)?(?: \(?required\)?)?$/i;

const asEmail = (value: string): string | null => {
  const email = value.trim().toLowerCase();
  return emailSchema.safeParse(email).success ? email : null;
};

/** The address the owner applied with: what the agent reported, else the Email field of the form it filled in. */
function appliedWithOf(job: JobWithMessage): string | null {
  if (job.appliedWith) return job.appliedWith;
  for (const capture of job.captures) {
    for (const { label, value } of fieldsSchema.parse(capture.fields)) {
      const email = OWN_EMAIL_LABEL.test(label.replace(/[*:]/g, '').trim()) ? asEmail(value) : null;
      if (email) return email;
    }
  }
  return null;
}

function extractedText(job: JobWithMessage, ...keys: string[]): string | null {
  const { extracted } = job;
  if (extracted === null || typeof extracted !== 'object' || Array.isArray(extracted)) return null;
  for (const key of keys) {
    const value = extracted[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

/** When it went out: marking it applied often happens later than sending it. */
const appliedAtOf = (job: JobWithMessage): Date =>
  new Date(Math.min(...[job.draftSentAt, job.statusChangedAt, job.statusChangedAt ? null : job.createdAt].flatMap((date) => (date ? [date.getTime()] : []))));

function toExpected(job: JobWithMessage, siteDomains: ReadonlySet<string>): Expected {
  const clues = cluesSchema.parse(job.replyClues);
  const clueAddresses = clues.filter((clue) => clue.includes('@')).map((clue) => clue.toLowerCase());
  // A clue with a dot and no space is a web domain; anything else is another name for the company.
  const clueDomains = clues.filter((clue) => !clue.includes('@') && /^[^\s]+\.[a-z]{2,}$/i.test(clue)).map((clue) => clue.toLowerCase());
  const sentTo = [job.draftStatus === 'sent' && job.draftChannel === 'email' ? job.draftTo : null, job.contact].flatMap((value) => {
    const email = value ? asEmail(value) : null;
    return email ? [email] : [];
  });
  const links = [job.url, job.contact, extractedText(job, 'applyUrl', 'applyLink', 'apply', 'website'), ...job.captures.map((capture) => capture.pageUrl)];
  const domains = [...links, ...sentTo].flatMap((link) => {
    const domain = link && /^https?:\/\/|@/i.test(link) ? companyDomain(link) : null;
    // A job website the owner watches, or gets alerts from, is not the company, however the link looks.
    return domain && !siteDomains.has(domain) ? [domain] : [];
  });
  return {
    jobId: job.id,
    company: extractedText(job, 'company') ?? '',
    title: extractedText(job, 'role', 'title'),
    appliedAt: appliedAtOf(job),
    addresses: [...new Set([...sentTo, ...clueAddresses])],
    domains: [...new Set([...domains, ...clueDomains])],
    otherNames: clues.filter((clue) => !clue.includes('@') && !clueDomains.includes(clue.toLowerCase())),
    appliedWith: appliedWithOf(job),
  };
}

/** Gmail ignores dots and anything after a plus, and googlemail.com is gmail.com. */
function sameMailboxKey(address: string): string {
  const [name = '', domain = ''] = address.toLowerCase().split('@');
  const base = name.split('+')[0] ?? '';
  return domain === 'gmail.com' || domain === 'googlemail.com' ? `${base.replaceAll('.', '')}@gmail.com` : `${base}@${domain}`;
}

function searchFor(appliedWith: string | null, accounts: readonly Pick<EmailAccount, 'address' | 'checkReplies'>[]): ReplySearch {
  if (!appliedWith) return 'every_inbox';
  const account = accounts.find((item) => sameMailboxKey(item.address) === sameMailboxKey(appliedWith));
  if (!account) return 'not_added';
  return account.checkReplies ? 'applied_inbox' : 'not_checked';
}

/** Which applications may still get an answer, and what is known about who will send it. */
export class ExpectedReplyService {
  constructor(private readonly prisma: PrismaClient) {}

  private async expected(now: Date): Promise<Expected[]> {
    const since = new Date(now.getTime() - WAIT_DAYS * DAY_MS);
    const [jobs, sites, accounts] = await Promise.all([
      findJobsAwaitingReply(this.prisma, since),
      this.prisma.source.findMany({ select: { url: true } }),
      findEmailAccounts(this.prisma),
    ]);
    const senders = accounts.flatMap((account) => sendersFromText(account.senders));
    const siteDomains = new Set([...sites.map((site) => site.url), ...senders].flatMap((site) => companyDomain(site) ?? []));
    return jobs.map((job) => toExpected(job, siteDomains)).filter((job) => job.appliedAt >= since);
  }

  /** For the owner's Sources page, newest first. */
  async list(now = new Date()): Promise<{ items: ExpectedReplyDto[] }> {
    const [jobs, accounts] = await Promise.all([this.expected(now), findEmailAccounts(this.prisma)]);
    const items = jobs
      .sort((a, b) => b.appliedAt.getTime() - a.appliedAt.getTime())
      .map((job) => ({
        jobId: job.jobId,
        company: job.company || null,
        title: job.title,
        appliedAt: job.appliedAt.toISOString(),
        appliedWith: job.appliedWith,
        search: searchFor(job.appliedWith, accounts),
      }));
    return { items };
  }

  /** What to look for in one inbox: applications sent from it, and those sent from nobody knows where. */
  async forInbox(account: Pick<EmailAccount, 'address' | 'checkReplies'>, now = new Date()): Promise<ExpectedReply[]> {
    return (await this.expected(now)).filter(
      ({ appliedWith, company, addresses, domains, otherNames }) =>
        ['applied_inbox', 'every_inbox'].includes(searchFor(appliedWith, [account])) && [company, ...addresses, ...domains, ...otherNames].some(Boolean),
    );
  }

  /** Applications with no company name: a reply to them can hardly be recognised, so the agent is asked to fill it in. */
  async withoutCompany(now = new Date()): Promise<{ jobId: string; title: string | null }[]> {
    return (await this.expected(now)).filter((job) => !job.company).map(({ jobId, title }) => ({ jobId, title }));
  }

  /** Remembers who wrote about an application, so the company's next email is found by itself. */
  async learnSender(jobId: string, clue: string | null): Promise<void> {
    const job = clue ? await findJobById(this.prisma, jobId) : null;
    if (!clue || !job) return;
    const clues = cluesSchema.parse(job.replyClues);
    if (clues.length >= MAX_CLUES || clues.some((known) => known.toLowerCase() === clue.toLowerCase())) return;
    await updateJob(this.prisma, jobId, { replyClues: [...clues, clue] });
    await forgetIgnoredReplies(this.prisma);
  }

  /** What an agent learned about where a reply will come from and arrive. */
  async setClues(jobId: string, body: SetReplyCluesBody): Promise<ReplyCluesDto> {
    if (!(await findJobById(this.prisma, jobId))) throw notFound('Job');
    const shared = (body.replyClues ?? []).filter((clue) => !clue.includes('@') && /^[^\s]+\.[a-z]{2,}$/i.test(clue) && !companyDomain(clue));
    if (shared.length > 0) {
      throw new AppError(400, 'VALIDATION_ERROR', `${shared.join(', ')} is not the company's own domain: anyone, or every company, writes from there. Give an exact address instead.`);
    }
    const job = await updateJob(this.prisma, jobId, {
      ...(body.appliedWith !== undefined ? { appliedWith: body.appliedWith } : {}),
      ...(body.replyClues !== undefined ? { replyClues: body.replyClues } : {}),
    });
    await forgetIgnoredReplies(this.prisma);
    return { jobId: job.id, appliedWith: job.appliedWith, replyClues: cluesSchema.parse(job.replyClues) };
  }
}
