import 'server-only';
import { sendNotification, WebPushError } from 'web-push';
import type { DbClient } from '@/lib/db';
import { emailConfig, pushConfig, siteUrl, type EmailConfig, type PushConfig } from '@/lib/notify-config';
import { unsubscribeToken, type EmailKind } from '@/lib/unsubscribe-token';

/**
 * Telling owners about their work on the hosted site (docs/plans/mobile.md, M1-5): an email through Brevo and a
 * push to every browser that allowed one. Only website data is here, so only website drafts and jobs are told
 * about; chats and emails stay on the owner's computer. A failed send is logged and never fails the request
 * that caused it.
 */

/**
 * An agent often saves several drafts in a row. After each save we wait this long (lib/after-response.ts); if another
 * draft was saved meanwhile, that save's wait tells about all of them. Under Vercel Hobby's 300 s per function.
 */
export const draftNoticeTiming = { settleMs: 90_000 };
/** A daily summary at most this often, so a late cron run does not send two in one day. */
const DAILY_GAP_MS = 20 * 60 * 60 * 1000;
/** Brevo's free plan sends about 300 emails a day in all; the daily summaries keep well under that. */
export const DAILY_SUMMARIES_PER_RUN = 200;
const TITLES_SHOWN = 5;

interface Notice {
  subject: string;
  /** Plain lines for the email and the notification. */
  lines: string[];
  link: { label: string; path: string };
  kind: EmailKind;
}

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char);

/** One line, short enough for a subject or a notification: no line breaks a header could be split with. */
const oneLine = (text: string, max = 120) => {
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

function emailHtml(notice: Notice, unsubscribeUrl: string): string {
  const site = siteUrl();
  const paragraphs = notice.lines.map((line) => `<p style="margin:0 0 12px">${escapeHtml(line)}</p>`).join('');
  return [
    '<!doctype html><html><body style="margin:0;padding:24px;background:#f7f8fa;font-family:Arial,Helvetica,sans-serif;color:#111;font-size:15px;line-height:1.5">',
    '<div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #d9dce1;padding:24px">',
    '<p style="margin:0 0 16px;font-weight:bold">Job Gateway</p>',
    paragraphs,
    `<p style="margin:20px 0"><a href="${escapeHtml(site + notice.link.path)}" style="background:#111;color:#fff;padding:10px 16px;text-decoration:none;font-weight:bold">${escapeHtml(notice.link.label)}</a></p>`,
    `<p style="margin:24px 0 0;font-size:12px;color:#5b616b">You get this because you use Job Gateway. <a href="${escapeHtml(unsubscribeUrl)}" style="color:#5b616b">Turn these emails off</a>.</p>`,
    '</div></body></html>',
  ].join('');
}

/** Sends one email through Brevo's API. True when Brevo took it. */
async function sendEmail(config: EmailConfig, to: string, userId: string, notice: Notice): Promise<boolean> {
  const query = new URLSearchParams({ u: userId, k: notice.kind, t: unsubscribeToken(userId, notice.kind) });
  const unsubscribeUrl = `${siteUrl()}/unsubscribe?${query.toString()}`;
  const oneClickUrl = `${siteUrl()}/api/notifications/unsubscribe?${query.toString()}`;
  try {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': config.apiKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { email: config.fromEmail, name: config.fromName },
        to: [{ email: to }],
        subject: oneLine(notice.subject, 150),
        htmlContent: emailHtml(notice, unsubscribeUrl),
        tags: [`notice-${notice.kind}`],
        // Mail apps show their own "unsubscribe" button with these, and Gmail and Yahoo expect them.
        headers: { 'List-Unsubscribe': `<${oneClickUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (response.ok) return true;
    // Brevo's error body is { code, message } and holds no secret.
    console.error(`Brevo refused an email (${String(response.status)}):`, (await response.text()).slice(0, 300));
  } catch (error) {
    console.error('Sending an email failed:', error instanceof Error ? error.message : 'an unknown error');
  }
  return false;
}

/** Pushes to every browser the account allowed; drops the ones the push service says are gone. Count delivered. */
async function sendPush(db: DbClient, config: PushConfig, userId: string, notice: Notice): Promise<number> {
  const subscriptions = await db.pushSubscription.findMany({ where: { userId }, select: { id: true, endpoint: true, p256dh: true, auth: true } });
  const payload = JSON.stringify({ title: oneLine(notice.subject, 80), body: oneLine(notice.lines.join(' '), 180), url: notice.link.path, tag: notice.kind });
  const results = await Promise.all(
    subscriptions.map(async (subscription) => {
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

/** Email (when the owner has it on) and push, for one notice. */
async function tell(db: DbClient, user: { id: string; email: string }, notice: Notice, emailOn: boolean): Promise<{ emailed: boolean; pushed: number }> {
  const email = emailConfig();
  const push = pushConfig();
  const [emailed, pushed] = await Promise.all([
    email && emailOn ? sendEmail(email, user.email, user.id, notice) : Promise.resolve(false),
    push ? sendPush(db, push, user.id, notice) : Promise.resolve(0),
  ]);
  return { emailed, pushed };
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
  if (savedAt && (await db.websiteJob.count({ where: { userId, draftStatus: 'pending', draftUpdatedAt: { gt: savedAt } } })) > 0) return false;
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, email: true, emailDrafts: true, draftsToldUpTo: true } });
  if (!user) return false;
  const drafts = await db.websiteJob.findMany({
    where: { userId, draftStatus: 'pending', ...(user.draftsToldUpTo ? { draftUpdatedAt: { gt: user.draftsToldUpTo } } : {}) },
    orderBy: { draftUpdatedAt: 'desc' },
    select: { url: true, extracted: true, draftUpdatedAt: true },
    take: 50,
  });
  if (drafts.length === 0) return false;
  const newest = drafts[0]?.draftUpdatedAt ?? now;
  const claimed = await db.user.updateMany({
    where: { id: userId, draftsToldUpTo: user.draftsToldUpTo },
    data: { draftsToldUpTo: newest },
  });
  if (claimed.count === 0) return false;
  const names = drafts.slice(0, TITLES_SHOWN).map(jobName);
  const more = drafts.length - names.length;
  const notice: Notice =
    drafts.length === 1
      ? { subject: `Draft waiting: ${names[0] ?? 'a website job'}`, lines: [`Your agent wrote a draft for ${names[0] ?? 'a website job'}. It waits for your approval before anything is sent.`], link: { label: 'Read and approve', path: '/agent#approval' }, kind: 'drafts' }
      : {
          subject: `${String(drafts.length)} drafts are waiting for you`,
          lines: [`Your agent wrote ${String(drafts.length)} drafts. They wait for your approval before anything is sent.`, ...names, ...(more > 0 ? [`and ${String(more)} more`] : [])],
          link: { label: 'Read and approve', path: '/agent#approval' },
          kind: 'drafts',
        };
  await tell(db, user, notice, user.emailDrafts);
  return true;
}

/**
 * The daily summary, from Vercel's daily cron: new website jobs since the last one and drafts still waiting.
 * Nobody hears about a day with nothing in it. At most DAILY_SUMMARIES_PER_RUN accounts a run, longest waiting first.
 */
export async function sendDailySummaries(db: DbClient, now = new Date()): Promise<{ checked: number; told: number }> {
  if (!canNotify()) return { checked: 0, told: 0 };
  const due = new Date(now.getTime() - DAILY_GAP_MS);
  const users = await db.user.findMany({
    where: { OR: [{ dailySentAt: null }, { dailySentAt: { lt: due } }] },
    orderBy: [{ dailySentAt: { sort: 'asc', nulls: 'first' } }, { id: 'asc' }],
    select: { id: true, email: true, emailDaily: true, dailySentAt: true },
    take: DAILY_SUMMARIES_PER_RUN,
  });
  let told = 0;
  for (const user of users) {
    const since = user.dailySentAt ?? new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const claimed = await db.user.updateMany({ where: { id: user.id, dailySentAt: user.dailySentAt }, data: { dailySentAt: now } });
    if (claimed.count === 0) continue;
    const [found, waiting] = await Promise.all([
      db.websiteJob.count({ where: { userId: user.id, status: 'new', createdAt: { gt: since } } }),
      db.websiteJob.count({ where: { userId: user.id, draftStatus: 'pending' } }),
    ]);
    if (found === 0 && waiting === 0) continue;
    const jobs = `${String(found)} new ${found === 1 ? 'job' : 'jobs'}`;
    const drafts = `${String(waiting)} ${waiting === 1 ? 'draft is' : 'drafts are'} waiting for your approval`;
    const notice: Notice = {
      subject: found > 0 ? `Your agent found ${jobs} today` : `${drafts.charAt(0).toUpperCase()}${drafts.slice(1)}`,
      lines: [...(found > 0 ? [`Your agent found ${jobs} on your job websites since yesterday.`] : []), ...(waiting > 0 ? [`${drafts.charAt(0).toUpperCase()}${drafts.slice(1)}.`] : [])],
      link: waiting > 0 ? { label: 'Open your drafts', path: '/agent#approval' } : { label: 'See the jobs', path: '/jobs' },
      kind: 'daily',
    };
    await tell(db, user, notice, user.emailDaily);
    told += 1;
  }
  return { checked: users.length, told };
}

/** "Send a test" on the settings: once a minute at most, to the owner's email (if on) and every allowed browser. */
export async function sendTestNotice(db: DbClient, userId: string, now = new Date()): Promise<{ emailed: boolean; pushed: number } | null> {
  const claimed = await db.user.updateMany({
    where: { id: userId, OR: [{ testNoticeAt: null }, { testNoticeAt: { lt: new Date(now.getTime() - 60_000) } }] },
    data: { testNoticeAt: now },
  });
  if (claimed.count === 0) return null;
  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true, email: true } });
  return tell(db, user, { subject: 'Test from Job Gateway', lines: ['Notifications work. You will hear from us when your agent has a draft for you to approve.'], link: { label: 'Open Job Gateway', path: '/' }, kind: 'drafts' }, true);
}
