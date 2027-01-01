import 'server-only';
import { sendNotification, WebPushError } from 'web-push';
import type { DbClient } from '@/lib/db';
import { emailConfig, pushConfig, siteUrl, type EmailConfig, type PushConfig } from '@/lib/notify-config';
import { renderEmail, type EmailContent } from '@/lib/email-template';
import { agentPageHref } from '@/lib/agent-pages';
import { CONTACT_EMAIL } from '@/lib/contact';
import { unsubscribeToken, type EmailKind } from '@/lib/unsubscribe-token';
import { isPushServiceUrl } from '@/schemas/notifications.schema';
import { gatewayCounts } from './daily-counts.service';
import { draftOpenWhere } from './website-jobs.service';

/**
 * Telling owners about their work on the hosted site (docs/plans/mobile.md, M1-5): an email through Brevo and a
 * push to every browser that allowed one. Only website data is here, so only website drafts and jobs are named; of
 * those on the owner's computer the daily summary knows how many there are (daily-counts.service.ts), nothing more. A failed send is logged and never fails the request
 * that caused it.
 */

/**
 * An agent often saves several drafts in a row. After each save we wait this long (lib/after-response.ts); if another
 * draft was saved meanwhile, that save's wait tells about all of them. Under Vercel Hobby's 300 s per function.
 */
export const draftNoticeTiming = { settleMs: 90_000 };
/** A daily summary at most this often, so a late cron run does not send two in one day. */
const DAILY_GAP_MS = 20 * 60 * 60 * 1000;
/**
 * Brevo's free plan sends about 300 emails a day in all. A daily run sends at most this many (summaries first, then
 * news and updates), leaving room for the draft emails that come through the day.
 */
export const EMAILS_PER_RUN = 250;
export const DAILY_SUMMARIES_PER_RUN = 200;
/** The daily run starts no new account after this long, so it ends well inside Vercel Hobby's 300 s per function. */
export const DAILY_RUN_BUDGET_MS = 240_000;
/**
 * Daily summaries sent at once. Brevo allows 1,000 email requests a second on every plan; five at about a second each
 * stays far under it, and the day's limit is kept by EMAILS_PER_RUN.
 */
export const DAILY_SUMMARY_SENDS_AT_ONCE = 5;
const TITLES_SHOWN = 5;

export interface Notice {
  subject: string;
  /** The notification's text on a phone or computer. */
  pushText: string;
  /** Where the button and the notification lead, on this site. */
  path: string;
  /** `welcome` is sent once and cannot be turned off, so it has no unsubscribe link. */
  kind: EmailKind | 'welcome';
  email: EmailContent;
}

/** One line, short enough for a subject or a notification: no line breaks a header could be split with. */
export const oneLine = (text: string, max = 120) => {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
};

/** A website job's name as the dashboard shows it: the role the agent reported, else its address. */
function jobName(job: { extracted: unknown; url: string }): string {
  const extracted = job.extracted as { role?: unknown; company?: unknown } | null;
  const role = typeof extracted?.role === 'string' && extracted.role.trim() ? extracted.role : null;
  if (!role) return oneLine(job.url, 80);
  return oneLine(typeof extracted?.company === 'string' && extracted.company.trim() ? `${role} at ${extracted.company}` : role, 100);
}

/** The site a job was found on, without "www.". */
function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return oneLine(url, 60);
  }
}

const CHANNEL_NAMES: Record<string, string> = { x: 'X', linkedin: 'LinkedIn', telegram: 'Telegram', whatsapp: 'WhatsApp' };

/** Where a draft goes once approved: "By email to hr@example.com", "Application form on kora.com". */
function draftRoute(job: { url: string; draftChannel: string | null; draftTo: string | null }): string {
  const to = job.draftTo ? oneLine(job.draftTo, 80) : null;
  if (job.draftChannel === 'form') return `Application form on ${hostOf(job.url)}`;
  if (job.draftChannel === 'email') return to ? `By email to ${to}` : 'By email';
  const channel = job.draftChannel ? CHANNEL_NAMES[job.draftChannel] : undefined;
  if (channel) return to ? `On ${channel} to ${to}` : `On ${channel}`;
  return to ? `To ${to}` : 'Waiting for your approval';
}

const capitalise = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
const plural = (count: number, one: string, many: string) => `${String(count)} ${count === 1 ? one : many}`;

/** Why each kind of email comes, in its footer. */
const WHY: Record<EmailKind, string> = {
  drafts: 'You get this because draft emails are on.',
  daily: 'Sent once a day, when there is something new.',
  news: 'You get this because news emails are on.',
};

/** How an email went: `limited` is Brevo's 429 (the day's or the minute's sending limit), so later ones fail too. */
export type EmailResult = 'sent' | 'off' | 'failed' | 'limited';

/** Sends one email through Brevo's API. */
async function sendEmail(config: EmailConfig, to: string, userId: string, notice: Notice): Promise<EmailResult> {
  const query = notice.kind === 'welcome' ? null : new URLSearchParams({ u: userId, k: notice.kind, t: unsubscribeToken(userId, notice.kind) }).toString();
  const unsubscribeUrl = query === null ? null : `${siteUrl()}/unsubscribe?${query}`;
  try {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': config.apiKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { email: config.fromEmail, name: config.fromName },
        to: [{ email: to }],
        subject: oneLine(notice.subject, 150),
        htmlContent: renderEmail(notice.email, { site: siteUrl(), unsubscribe: unsubscribeUrl, settings: `${siteUrl()}/agent#notifications` }),
        tags: [`notice-${notice.kind}`],
        // Mail apps show their own "unsubscribe" button with these, and Gmail and Yahoo expect them.
        ...(query === null ? {} : { headers: { 'List-Unsubscribe': `<${siteUrl()}/api/notifications/unsubscribe?${query}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } }),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (response.ok) return 'sent';
    // Brevo's error body is { code, message } and holds no secret.
    console.error(`Brevo refused an email (${String(response.status)}):`, (await response.text()).slice(0, 300));
    if (response.status === 429) return 'limited';
  } catch (error) {
    console.error('Sending an email failed:', error instanceof Error ? error.message : 'an unknown error');
  }
  return 'failed';
}

/**
 * Pushes to every browser the account allowed; drops the ones the push service says are gone, and any saved before
 * only real push services were taken (they are never sent to). Count delivered.
 */
async function sendPush(db: DbClient, config: PushConfig, userId: string, notice: Notice): Promise<number> {
  const subscriptions = await db.pushSubscription.findMany({ where: { userId }, select: { id: true, endpoint: true, p256dh: true, auth: true } });
  const payload = JSON.stringify({ title: oneLine(notice.subject, 80), body: oneLine(notice.pushText, 180), url: notice.path, tag: notice.kind });
  const results = await Promise.all(
    subscriptions.map(async (subscription) => {
      if (!isPushServiceUrl(subscription.endpoint)) {
        await db.pushSubscription.deleteMany({ where: { id: subscription.id, userId } });
        return false;
      }
      try {
        await sendNotification({ endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } }, payload, {
          vapidDetails: config,
          TTL: 24 * 60 * 60,
          urgency: notice.kind === 'drafts' ? 'high' : 'normal',
          topic: notice.kind,
          timeout: 10_000,
        });
        return true;
      } catch (error) {
        if (error instanceof WebPushError && (error.statusCode === 404 || error.statusCode === 410)) {
          await db.pushSubscription.deleteMany({ where: { id: subscription.id, userId } });
        } else {
          console.error('A push failed:', error instanceof WebPushError ? `status ${String(error.statusCode)}` : error instanceof Error ? error.message : 'an unknown error');
        }
        return false;
      }
    }),
  );
  return results.filter(Boolean).length;
}

/** Email (when the owner has it on) and push (unless `push` is false), for one notice. */
export async function tell(
  db: DbClient,
  user: { id: string; email: string },
  notice: Notice,
  emailOn: boolean,
  { push: pushOn = true }: { push?: boolean } = {},
): Promise<{ emailed: boolean; email: EmailResult; pushed: number }> {
  const email = emailConfig();
  const push = pushOn ? pushConfig() : null;
  const [result, pushed] = await Promise.all([
    email && emailOn ? sendEmail(email, user.email, user.id, notice) : Promise.resolve<EmailResult>('off'),
    push ? sendPush(db, push, user.id, notice) : Promise.resolve(0),
  ]);
  return { emailed: result === 'sent', email: result, pushed };
}

/** The one email a new account gets: what Job Gateway does and the first steps, in order. */
export function welcomeNotice(): Notice {
  const site = siteUrl();
  return {
    subject: 'Welcome to Job Gateway',
    pushText: 'Add a job website to start.',
    path: '/sources?tab=sites#add-site',
    kind: 'welcome',
    email: {
      preheader: 'Add a job website and connect your AI agent to start.',
      headline: 'Your account is ready',
      blocks: [
        { kind: 'text', text: 'Job Gateway puts the jobs you find online in one list. Your AI agent goes through them, picks the ones that fit you and writes the applications. Nothing is sent until you approve it, unless you choose otherwise.' },
        { kind: 'part', title: '1. Add a job website', text: 'Paste the address of a page where you look for jobs.', button: { label: 'Add a job website', url: `${site}/sources?tab=sites#add-site` } },
        { kind: 'part', title: '2. Connect your AI agent', text: 'Make a key on the Agent page and give it to your AI, such as Claude Code.', links: [{ label: 'Open the Agent page', url: `${site}${agentPageHref('instructions')}#agent-key` }] },
        { kind: 'part', title: '3. Get jobs from your chats and email too', text: 'This is optional. Install the app on your computer to read the WhatsApp, Telegram and alert emails you choose.', links: [{ label: 'Get the app', url: `${site}/gateway` }] },
        { kind: 'part', title: 'Stuck?', links: [{ label: `Email ${CONTACT_EMAIL}`, url: `mailto:${CONTACT_EMAIL}?subject=Job%20Gateway%20help` }] },
      ],
      why: 'You got this because you just signed up with this address. We send it once.',
    },
  };
}

/** Emails a new account its welcome. Nothing is pushed: no browser has allowed that yet. */
export async function sendWelcome(db: DbClient, user: { id: string; email: string }): Promise<boolean> {
  return (await tell(db, user, welcomeNotice(), true, { push: false })).emailed;
}

/** Whether anything can be sent at all; without keys nothing is read either. */
export const canNotify = (): boolean => emailConfig() !== null || pushConfig() !== null;

/**
 * Tells the owner about website drafts that started waiting since the last notice, in one email and push. Called
 * after an agent or a gateway saved drafts. `savedAt`: when the save that asked was made; if a draft was saved after
 * it, that later save tells instead, so a run of saves makes one notice. Two calls at once send one notice: the
 * account's row is claimed before anything is sent.
 */
export async function noticeWaitingDrafts(db: DbClient, userId: string, { now = new Date(), savedAt }: { now?: Date; savedAt?: Date } = {}): Promise<boolean> {
  if (!canNotify()) return false;
  if (savedAt && (await db.websiteJob.count({ where: { userId, draftStatus: 'pending', draftUpdatedAt: { gt: savedAt }, AND: [draftOpenWhere(db)] } })) > 0) return false;
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, email: true, emailDrafts: true, draftsToldUpTo: true } });
  if (!user) return false;
  const drafts = await db.websiteJob.findMany({
    where: { userId, draftStatus: 'pending', AND: [draftOpenWhere(db)], ...(user.draftsToldUpTo ? { draftUpdatedAt: { gt: user.draftsToldUpTo } } : {}) },
    orderBy: { draftUpdatedAt: 'desc' },
    select: { url: true, extracted: true, draftUpdatedAt: true, draftChannel: true, draftTo: true },
    take: 50,
  });
  if (drafts.length === 0) return false;
  const newest = drafts[0]?.draftUpdatedAt ?? now;
  const claimed = await db.user.updateMany({
    where: { id: userId, draftsToldUpTo: user.draftsToldUpTo },
    data: { draftsToldUpTo: newest },
  });
  if (claimed.count === 0) return false;
  const shown = drafts.slice(0, TITLES_SHOWN);
  const more = drafts.length - shown.length;
  const first = jobName(drafts[0] ?? { extracted: null, url: 'a website job' });
  const url = `${siteUrl()}/agent#approval`;
  const rows = shown.map((job) => ({ title: jobName(job), meta: draftRoute(job), url }));
  const approve = { kind: 'buttons' as const, buttons: [{ label: 'Read and approve', url }] };
  const notice: Notice =
    drafts.length === 1
      ? {
          subject: `Draft waiting: ${first}`,
          pushText: `Your agent wrote a draft for ${first}. It waits for your approval.`,
          path: '/agent#approval',
          kind: 'drafts',
          email: {
            preheader: 'Your agent wrote a draft. It waits for your approval.',
            needsOwner: true,
            headline: 'A draft is waiting for you',
            blocks: [{ kind: 'text', text: 'Your agent wrote this. Nothing is sent until you approve it.' }, { kind: 'rows', rows }, approve],
            why: WHY.drafts,
          },
        }
      : {
          subject: `${String(drafts.length)} drafts are waiting for you`,
          pushText: `${shown.map(jobName).slice(0, 2).join(', ')}${drafts.length > 2 ? ` and ${String(drafts.length - 2)} more` : ''}`,
          path: '/agent#approval',
          kind: 'drafts',
          email: {
            preheader: `${shown.map(jobName).slice(0, 2).join(', ')}${drafts.length > 2 ? ` and ${String(drafts.length - 2)} more` : ''}`,
            needsOwner: true,
            headline: `${String(drafts.length)} drafts are waiting for you`,
            blocks: [
              { kind: 'text', text: 'Your agent wrote these. Nothing is sent until you approve it.' },
              { kind: 'rows', rows, ...(more > 0 ? { more: `and ${String(more)} more` } : {}) },
              approve,
            ],
            why: WHY.drafts,
          },
        };
  await tell(db, user, notice, user.emailDrafts);
  return true;
}

/**
 * The daily summary, from Vercel's daily cron: new website jobs since the last one and drafts still waiting.
 * Nobody hears about a day with nothing in it. At most DAILY_SUMMARIES_PER_RUN accounts a run, longest waiting first.
 * No account is started after `deadline` (a Date.now() time), and the run stops at Brevo's sending limit. An account
 * whose summary reached nobody (the email failed and no browser got the push) is put back to be tried next run.
 * DAILY_SUMMARY_SENDS_AT_ONCE accounts are worked on at a time.
 */
export async function sendDailySummaries(db: DbClient, now = new Date(), deadline = Number.POSITIVE_INFINITY): Promise<{ checked: number; told: number }> {
  if (!canNotify()) return { checked: 0, told: 0 };
  const due = new Date(now.getTime() - DAILY_GAP_MS);
  const users = await db.user.findMany({
    where: { OR: [{ dailySentAt: null }, { dailySentAt: { lt: due } }] },
    orderBy: [{ dailySentAt: { sort: 'asc', nulls: 'first' } }, { id: 'asc' }],
    select: { id: true, email: true, emailDaily: true, dailySentAt: true },
    take: DAILY_SUMMARIES_PER_RUN,
  });
  let told = 0;
  let next = 0;
  let limited = false;
  // A few workers take the next account in turn. At Brevo's 429 no worker starts another; the ones sending finish.
  const worker = async () => {
    while (!limited && Date.now() < deadline) {
      const user = users[next];
      if (!user) return;
      next += 1;
      // One account's failure (a database error, say) is logged and the others carry on; its claim was given back.
      const result = await summariseOne(db, user, now).catch((error: unknown) => {
        console.error('A daily summary failed:', error instanceof Error ? error.message : 'an unknown error');
        return { told: false, limited: false };
      });
      if (result.told) told += 1;
      if (result.limited) limited = true;
    }
  };
  await Promise.all(Array.from({ length: DAILY_SUMMARY_SENDS_AT_ONCE }, worker));
  return { checked: users.length, told };
}

/** One account's daily summary: claimed first so no run sends it twice, and given back if it reached nobody. */
async function summariseOne(
  db: DbClient,
  user: { id: string; email: string; emailDaily: boolean; dailySentAt: Date | null },
  now: Date,
): Promise<{ told: boolean; limited: boolean }> {
  const nothing = { told: false, limited: false };
  const since = user.dailySentAt ?? new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const claimed = await db.user.updateMany({ where: { id: user.id, dailySentAt: user.dailySentAt }, data: { dailySentAt: now } });
  if (claimed.count === 0) return nothing;
  try {
    return await summariseClaimed(db, user, now, since);
  } catch (error) {
    // Give the claim back, so the next run tries this account again.
    await db.user.updateMany({ where: { id: user.id, dailySentAt: now }, data: { dailySentAt: user.dailySentAt } }).catch(() => undefined);
    throw error;
  }
}

async function summariseClaimed(
  db: DbClient,
  user: { id: string; email: string; emailDaily: boolean; dailySentAt: Date | null },
  now: Date,
  since: Date,
): Promise<{ told: boolean; limited: boolean }> {
  const nothing = { told: false, limited: false };
  const [siteFound, siteWaiting, siteApplied, newest, app] = await Promise.all([
    db.websiteJob.count({ where: { userId: user.id, status: 'new', createdAt: { gt: since } } }),
    db.websiteJob.count({ where: { userId: user.id, draftStatus: 'pending', AND: [draftOpenWhere(db)] } }),
    db.websiteJob.count({ where: { userId: user.id, status: 'applied', statusChangedAt: { gt: since } } }),
    db.websiteJob.findMany({
      where: { userId: user.id, status: 'new', createdAt: { gt: since } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true, url: true, extracted: true },
      take: TITLES_SHOWN,
    }),
    gatewayCounts(db, user.id, user.dailySentAt, now),
  ]);
  // A gateway that keeps a copy here counted these website jobs too.
  const own = app.withWebsiteJobs ? 0 : 1;
  const found = Math.max(app.found + siteFound * own, siteFound);
  const waiting = Math.max(app.waiting + siteWaiting * own, siteWaiting);
  const applied = Math.max(app.applied + siteApplied * own, siteApplied);
  /** Some of them are only on the owner's computer. */
  const onComputer = found > siteFound;
  if (found === 0 && waiting === 0) return nothing;
  const jobs = plural(found, 'new job', 'new jobs');
  const drafts = `${plural(waiting, 'draft is', 'drafts are')} waiting for your approval`;
  const toDrafts = { label: waiting === 1 ? 'Read your draft' : 'Read your drafts', url: `${siteUrl()}/agent#approval` };
  const headline = onComputer ? `You have ${jobs} today` : `Your agent found ${jobs} today`;
  const notice: Notice = {
    subject: found > 0 ? headline : capitalise(drafts),
    pushText: [found > 0 ? onComputer ? `${capitalise(jobs)} today.` : `${capitalise(jobs)} on your job websites.` : '', waiting > 0 ? `${capitalise(drafts)}.` : ''].filter(Boolean).join(' '),
    path: found > 0 ? '/jobs' : '/agent#approval',
    kind: 'daily',
    email: {
      preheader: [found > 0 ? capitalise(jobs) : '', waiting > 0 ? plural(waiting, 'draft waiting', 'drafts waiting') : '', applied > 0 ? plural(applied, 'application sent', 'applications sent') : ''].filter(Boolean).join(', '),
      headline: found > 0 ? headline : capitalise(drafts),
      blocks: [
        { kind: 'counts', cells: [{ label: 'New jobs', value: found, red: true }, { label: 'Drafts', value: waiting }, { label: 'Applied', value: applied }] },
        ...(newest.length > 0
          ? [{ kind: 'rows' as const, rows: newest.map((job) => ({ title: jobName(job), meta: hostOf(job.url), url: `${siteUrl()}/jobs?status=new&job=${job.id}` })), ...(found > newest.length ? { more: `and ${String(found - newest.length)} more` } : {}) }]
          : []),
        ...(onComputer ? [{ kind: 'text' as const, text: `Open Job Gateway on your computer to see ${newest.length > 0 ? 'the rest' : found === 1 ? 'it' : 'them'}.` }] : []),
        {
          kind: 'buttons',
          buttons: found > 0 ? [{ label: 'See the new jobs', url: `${siteUrl()}/jobs` }, ...(waiting > 0 ? [{ ...toDrafts, primary: false }] : [])] : [toDrafts],
        },
      ],
      why: WHY.daily,
    },
  };
  const result = await tell(db, user, notice, user.emailDaily);
  const reachedNobody = (result.email === 'failed' || result.email === 'limited') && result.pushed === 0;
  if (reachedNobody) await db.user.updateMany({ where: { id: user.id, dailySentAt: now }, data: { dailySentAt: user.dailySentAt } });
  return { told: !reachedNobody, limited: result.email === 'limited' };
}

/** "Send a test" on the settings: once a minute at most, to the owner's email (if on) and every allowed browser. */
export async function sendTestNotice(db: DbClient, userId: string, now = new Date()): Promise<{ emailed: boolean; pushed: number } | null> {
  const claimed = await db.user.updateMany({
    where: { id: userId, OR: [{ testNoticeAt: null }, { testNoticeAt: { lt: new Date(now.getTime() - 60_000) } }] },
    data: { testNoticeAt: now },
  });
  if (claimed.count === 0) return null;
  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true, email: true } });
  const { emailed, pushed } = await tell(
    db,
    user,
    {
      subject: 'Test from Job Gateway',
      pushText: 'Notifications work. You will hear from us when your agent has a draft for you to approve.',
      path: '/',
      kind: 'drafts',
      email: {
        preheader: 'Notifications work.',
        headline: 'Notifications work',
        blocks: [
          { kind: 'text', text: 'This is the test you asked for. Emails about your drafts and new jobs will look like this and come from this address.' },
          { kind: 'text', text: 'If this landed in Spam or Promotions, mark it as not spam so the next ones reach your inbox.' },
          { kind: 'buttons', buttons: [{ label: 'Open Job Gateway', url: siteUrl() }] },
        ],
        why: 'You got this because you pressed Send me a test.',
      },
    },
    true,
  );
  return { emailed, pushed };
}
