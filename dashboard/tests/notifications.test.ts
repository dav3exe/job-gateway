import { generateKeyPairSync } from 'node:crypto';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '@/lib/db';
import { readLinkKey, signAccountLink } from '@/lib/account-link-token';
import { welcomeLater } from '@/lib/after-response';
import { renderEmail } from '@/lib/email-template';
import { unsubscribeToken } from '@/lib/unsubscribe-token';
import { proxy } from '@/proxy';
import { signInWithGoogle } from '@/services/account.service';
import { announcementFormSchema, EMPTY_ANNOUNCEMENT } from '@/schemas/announcement.schema';
import { announcementFromForm, announcementNotice, createAnnouncement, latestAnnouncement, sendAnnouncements } from '@/services/announcements.service';
import { DAILY_SUMMARY_SENDS_AT_ONCE, draftNoticeTiming, noticeWaitingDrafts, sendDailySummaries } from '@/services/notifications.service';
import { saveDailyCounts } from '@/services/daily-counts.service';
import { MAX_BROWSERS, turnOffEmails } from '@/services/notification-settings.service';
import { createTestDb, type TestDb } from './helpers/test-db';

const now = vi.hoisted(() => ({ userId: null as string | null, db: null as unknown, later: [] as (() => Promise<void>)[] }));
const pushes = vi.hoisted(() => ({ sent: [] as { endpoint: string; payload: string }[], gone: new Set<string>() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/session', () => ({ currentUserId: () => Promise.resolve(now.userId) }));
vi.mock('@/lib/db', async (original) => ({ ...(await original<typeof import('@/lib/db')>()), db: () => now.db as Db }));
// Work queued for after the response runs when the test says so.
vi.mock('next/server', async (original) => ({
  ...(await original<typeof import('next/server')>()),
  after: (work: () => Promise<void>) => {
    now.later.push(work);
  },
}));
// The push services: never called for real.
vi.mock('web-push', async (original) => {
  const real = await original<typeof import('web-push')>();
  return {
    ...real,
    sendNotification: (subscription: { endpoint: string }, payload: string) => {
      if (pushes.gone.has(subscription.endpoint)) return Promise.reject(new real.WebPushError('Gone', 410, {}, '', subscription.endpoint));
      pushes.sent.push({ endpoint: subscription.endpoint, payload });
      return Promise.resolve({ statusCode: 201, body: '', headers: {} });
    },
  };
});

/** Brevo: every email the code tried to send, with its request. */
const emails: { to: string; subject: string; html: string; headers: Record<string, string>; apiKey: string | null }[] = [];
const sendToBrevo = (url: string, init: RequestInit) => {
  expect(url).toBe('https://api.brevo.com/v3/smtp/email');
  const body = JSON.parse(String(init.body)) as { to: { email: string }[]; subject: string; htmlContent: string; headers: Record<string, string> };
  emails.push({ to: body.to[0]!.email, subject: body.subject, html: body.htmlContent, headers: body.headers, apiKey: new Headers(init.headers).get('api-key') });
  return Promise.resolve(new Response(JSON.stringify({ messageId: '<1@relay>' }), { status: 201 }));
};
const brevo = vi.fn(sendToBrevo);

const VAPID = { publicKey: `B${'A'.repeat(86)}`, privateKey: 'a'.repeat(43) };
const BREVO_KEY = `xkeysib-${'k'.repeat(40)}`;

let test: TestDb;
let dave: string;
let chloe: string;
const minutes = (count: number) => count * 60_000;

async function runLater() {
  const work = now.later.splice(0);
  for (const item of work) await item();
}

/** A website job with a draft waiting, saved `at`. */
async function waitingDraft(userId: string, role: string, at = new Date()) {
  return test.db.websiteJob.create({
    data: {
      userId,
      createdBy: 'agent',
      url: `https://jobs.example.com/${role.replace(/\W/g, '-')}`,
      text: `${role} at Kora`,
      dedupeKey: role,
      extracted: { role, company: 'Kora' },
      draftChannel: 'email',
      draftTo: 'hr@example.com',
      draftText: 'I built the payments service at my last job and would like to do the same for your team.',
      draftStatus: 'pending',
      draftVersion: 1,
      draftUpdatedAt: at,
    },
  });
}

const subscribe = (userId: string, endpoint: string) => test.db.pushSubscription.create({ data: { userId, endpoint, p256dh: 'p'.repeat(87), auth: 'a'.repeat(22) } });

beforeAll(async () => {
  draftNoticeTiming.settleMs = 0;
  test = await createTestDb();
  now.db = test.db;
  vi.stubEnv('AUTH_MODE', 'accounts');
  vi.stubEnv('DATABASE_URL', 'postgresql://unused');
  vi.stubEnv('SESSION_SECRET', 'x'.repeat(40));
  vi.stubEnv('PUBLIC_SITE_URL', 'https://app.example.com');
  vi.stubGlobal('fetch', brevo);
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await test.close();
});
beforeEach(async () => {
  await test.reset();
  vi.stubEnv('BREVO_API_KEY', BREVO_KEY);
  vi.stubEnv('NOTIFY_FROM_EMAIL', 'jobs@example.com');
  vi.stubEnv('NEXT_PUBLIC_VAPID_PUBLIC_KEY', VAPID.publicKey);
  vi.stubEnv('VAPID_PRIVATE_KEY', VAPID.privateKey);
  vi.stubEnv('VAPID_SUBJECT', 'https://app.example.com');
  vi.stubEnv('CRON_SECRET', 'c'.repeat(40));
  emails.length = 0;
  pushes.sent.length = 0;
  pushes.gone.clear();
  now.later.length = 0;
  brevo.mockClear();
  dave = (await signInWithGoogle(test.db, { sub: 'dave', email: 'dave@example.com' })).userId;
  chloe = (await signInWithGoogle(test.db, { sub: 'chloe', email: 'chloe@example.com' })).userId;
  now.userId = dave;
});

describe('the welcome email', () => {
  it('goes to the new account after the response, with the first steps and nothing to turn off', async () => {
    welcomeLater({ id: dave, email: 'dave@example.com' });
    expect(emails).toHaveLength(0);
    await Promise.all(now.later.map((work) => work()));

    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({ to: 'dave@example.com', subject: 'Welcome to Job Gateway' });
    for (const link of ['/sources?tab=sites#add-site', '/agent?view=instructions#agent-key', '/gateway']) expect(emails[0]!.html).toContain(`href="https://app.example.com${link}"`);
    expect(emails[0]!.html).not.toMatch(/unsubscribe|Turn these emails off/);
    expect(emails[0]!.headers).toBeUndefined();
    expect(pushes.sent).toHaveLength(0);
  });

  it('is skipped where the site cannot send emails', () => {
    vi.stubEnv('BREVO_API_KEY', '');
    vi.stubEnv('NEXT_PUBLIC_VAPID_PUBLIC_KEY', '');
    welcomeLater({ id: dave, email: 'dave@example.com' });
    expect(now.later).toHaveLength(0);
  });
});

describe('a draft waiting for approval', () => {
  it('is emailed and pushed to its owner only, with the job’s name and a link to turn the emails off', async () => {
    await subscribe(dave, 'https://fcm.googleapis.com/fcm/send/dave');
    await subscribe(chloe, 'https://fcm.googleapis.com/fcm/send/chloe');
    await waitingDraft(dave, 'Backend engineer');

    expect(await noticeWaitingDrafts(test.db, dave)).toBe(true);

    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({ to: 'dave@example.com', subject: 'Draft waiting: Backend engineer at Kora', apiKey: BREVO_KEY });
    expect(emails[0]!.html).toContain('https://app.example.com/agent#approval');
    expect(emails[0]!.headers['List-Unsubscribe']).toContain(`https://app.example.com/api/notifications/unsubscribe?u=${dave}&k=drafts&t=${unsubscribeToken(dave, 'drafts')}`);
    expect(emails[0]!.headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    expect(pushes.sent.map((push) => push.endpoint)).toEqual(['https://fcm.googleapis.com/fcm/send/dave']);
    expect(JSON.parse(pushes.sent[0]!.payload)).toMatchObject({ title: 'Draft waiting: Backend engineer at Kora', url: '/agent#approval', tag: 'drafts' });
  });

  it('waits for the last of several drafts and tells about all of them once, then only about new ones', async () => {
    const start = Date.now();
    await waitingDraft(dave, 'Role one', new Date(start - 3000));
    // The first save's turn comes after the second was saved: the second's turn tells.
    await waitingDraft(dave, 'Role two', new Date(start - 1000));
    expect(await noticeWaitingDrafts(test.db, dave, { savedAt: new Date(start - 2000) })).toBe(false);
    expect(await noticeWaitingDrafts(test.db, dave, { savedAt: new Date(start) })).toBe(true);
    expect(emails.map((email) => email.subject)).toEqual(['2 drafts are waiting for you']);

    expect(await noticeWaitingDrafts(test.db, dave, { savedAt: new Date(start) })).toBe(false);
    await waitingDraft(dave, 'Role three', new Date(start + minutes(1)));
    expect(await noticeWaitingDrafts(test.db, dave, { savedAt: new Date(start + minutes(1)) })).toBe(true);
    expect(emails.map((email) => email.subject)).toEqual(['2 drafts are waiting for you', 'Draft waiting: Role three at Kora']);
  });

  it('sends one notice when two calls come at once', async () => {
    await waitingDraft(dave, 'Backend engineer');
    const results = await Promise.all([noticeWaitingDrafts(test.db, dave), noticeWaitingDrafts(test.db, dave)]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(emails).toHaveLength(1);
  });

  it('is only pushed once the owner turned draft emails off', async () => {
    await test.db.user.update({ where: { id: dave }, data: { emailDrafts: false } });
    await subscribe(dave, 'https://fcm.googleapis.com/fcm/send/dave');
    await waitingDraft(dave, 'Backend engineer');
    await noticeWaitingDrafts(test.db, dave);
    expect(emails).toHaveLength(0);
    expect(pushes.sent).toHaveLength(1);
  });

  it('forgets a browser the push service says is gone', async () => {
    await subscribe(dave, 'https://fcm.googleapis.com/fcm/send/old');
    await subscribe(dave, 'https://fcm.googleapis.com/fcm/send/new');
    pushes.gone.add('https://fcm.googleapis.com/fcm/send/old');
    await waitingDraft(dave, 'Backend engineer');
    await noticeWaitingDrafts(test.db, dave);
    expect((await test.db.pushSubscription.findMany({ select: { endpoint: true } })).map((row) => row.endpoint)).toEqual(['https://fcm.googleapis.com/fcm/send/new']);
  });

  it('never pushes to an address that is not a push service, and forgets it', async () => {
    await subscribe(dave, 'https://example.com/hook');
    await subscribe(dave, 'https://fcm.googleapis.com/fcm/send/dave');
    await waitingDraft(dave, 'Backend engineer');
    await noticeWaitingDrafts(test.db, dave);
    expect(pushes.sent.map((push) => push.endpoint)).toEqual(['https://fcm.googleapis.com/fcm/send/dave']);
    expect((await test.db.pushSubscription.findMany({ select: { endpoint: true } })).map((row) => row.endpoint)).toEqual(['https://fcm.googleapis.com/fcm/send/dave']);
  });

  it('escapes what an agent wrote, in the email and the subject', async () => {
    await waitingDraft(dave, '<script>x</script>\r\nBcc: someone');
    await noticeWaitingDrafts(test.db, dave);
    expect(emails[0]!.html).not.toContain('<script>');
    expect(emails[0]!.html).toContain('&lt;script&gt;');
    expect(emails[0]!.subject).not.toMatch(/[\r\n]/);
  });

  it('sends nothing and reads nothing while neither email nor push is set up', async () => {
    vi.stubEnv('BREVO_API_KEY', '');
    vi.stubEnv('VAPID_PRIVATE_KEY', '');
    await waitingDraft(dave, 'Backend engineer');
    expect(await noticeWaitingDrafts({} as Db, dave)).toBe(false);
    expect(brevo).not.toHaveBeenCalled();
  });

  it('follows an agent’s draft saved through the API, but not one the owner saved', async () => {
    const route = await import('@/app/api/v1/jobs/[id]/draft/route');
    const { makeAgentKey } = await import('@/services/agent-key.service');
    const key = await makeAgentKey(test.db, dave);
    const job = await test.db.websiteJob.create({ data: { userId: dave, createdBy: 'agent', url: 'https://jobs.example.com/1', text: 'Backend engineer at Kora', dedupeKey: 'one', extracted: { role: 'Backend engineer' } } });
    const body = { channel: 'email', to: 'hr@example.com', subject: 'Backend role', text: 'I built the payments service at my last job and would like to do the same for your team.' };
    const put = (headers: Record<string, string>) =>
      route.PUT(new Request('https://app.example.com/api/v1/jobs/x/draft', { method: 'PUT', headers, body: JSON.stringify(body) }), { params: Promise.resolve({ id: job.id }) });

    expect((await put({})).status).toBe(200);
    expect(now.later).toHaveLength(0);

    // An agent saving drafts one call at a time: one email, for both, after the last.
    const second = await test.db.websiteJob.create({ data: { userId: dave, createdBy: 'agent', url: 'https://jobs.example.com/2', text: 'Frontend engineer', dedupeKey: 'two', extracted: { role: 'Frontend engineer' } } });
    expect((await put({ Authorization: `Bearer ${key}` })).status).toBe(200);
    const first = now.later.splice(0);
    const putSecond = await route.PUT(
      new Request('https://app.example.com/api/v1/jobs/x/draft', { method: 'PUT', headers: { Authorization: `Bearer ${key}` }, body: JSON.stringify(body) }),
      { params: Promise.resolve({ id: second.id }) },
    );
    expect(putSecond.status).toBe(200);
    now.later.unshift(...first);
    expect(now.later).toHaveLength(2);
    await runLater();
    expect(emails.map((email) => email.subject)).toEqual(['2 drafts are waiting for you']);
  });
});

describe('the daily summary', () => {
  const job = (userId: string, name: string, createdAt: Date) =>
    test.db.websiteJob.create({ data: { userId, createdBy: 'agent', url: `https://jobs.example.com/${name}`, text: name, dedupeKey: name, createdAt } });

  it('tells each owner about new jobs and waiting drafts, and nobody about an empty day', async () => {
    await job(dave, 'one', new Date(Date.now() - minutes(30)));
    await job(dave, 'two', new Date(Date.now() - minutes(20)));
    await waitingDraft(dave, 'Role');
    expect(await sendDailySummaries(test.db)).toEqual({ checked: 2, told: 1 });
    expect(emails.map((email) => [email.to, email.subject])).toEqual([['dave@example.com', 'Your agent found 3 new jobs today']]);
    expect(emails[0]!.html).toContain('>Read your draft<');
    expect(emails[0]!.headers['List-Unsubscribe']).toContain('k=daily');
  });

  it('goes out once a day at most, and counts only jobs since the last one', async () => {
    const start = new Date();
    await job(dave, 'one', new Date(start.getTime() - minutes(5)));
    await sendDailySummaries(test.db, start);
    await job(dave, 'two', new Date(start.getTime() + minutes(5)));
    expect((await sendDailySummaries(test.db, new Date(start.getTime() + minutes(60)))).checked).toBe(0);
    await sendDailySummaries(test.db, new Date(start.getTime() + minutes(24 * 60)));
    expect(emails.map((email) => email.subject)).toEqual(['Your agent found 1 new job today', 'Your agent found 1 new job today']);
  });

  it('is tried again next run when the email failed and no browser got it', async () => {
    await job(dave, 'one', new Date(Date.now() - minutes(5)));
    brevo.mockImplementationOnce(() => Promise.resolve(new Response('{"code":"too_many"}', { status: 429 })));
    expect(await sendDailySummaries(test.db)).toEqual({ checked: 2, told: 0 });
    expect(await test.db.user.findUnique({ where: { id: dave }, select: { dailySentAt: true } })).toEqual({ dailySentAt: null });
    expect(await sendDailySummaries(test.db)).toMatchObject({ told: 1 });
    expect(emails.map((email) => email.to)).toEqual(['dave@example.com']);
  });

  it('starts no account after its deadline', async () => {
    await job(dave, 'one', new Date(Date.now() - minutes(5)));
    expect(await sendDailySummaries(test.db, new Date(), Date.now() - 1)).toMatchObject({ told: 0 });
    expect(emails).toHaveLength(0);
    expect(await test.db.user.count({ where: { dailySentAt: { not: null } } })).toBe(0);
  });

  it('is not emailed to an owner who turned it off', async () => {
    await test.db.user.update({ where: { id: dave }, data: { emailDaily: false } });
    await job(dave, 'one', new Date(Date.now() - minutes(5)));
    await sendDailySummaries(test.db);
    expect(emails).toHaveLength(0);
  });

  describe('with the desktop app', () => {
    const key = readLinkKey(generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'));
    const GATEWAY = 'gw_11111111-1111-4111-8111-111111111111';
    async function app(data: { syncKeyHash?: string } = {}) {
      await test.db.savedGateway.create({ data: { userId: dave, gatewayId: GATEWAY, name: 'PC', pairedAt: new Date(), lastSeenAt: new Date(), ...data } });
      return signAccountLink(key, { userId: dave, gatewayId: GATEWAY });
    }

    it('says how many jobs it found, and where they are', async () => {
      const token = await app();
      expect(await saveDailyCounts(test.db, key, token, null)).toEqual({ on: true, since: null });
      await saveDailyCounts(test.db, key, token, { since: null, found: 6, waiting: 2, applied: 3 });
      const first = new Date();
      expect(await sendDailySummaries(test.db, first)).toMatchObject({ told: 1 });
      expect(emails.map((email) => email.subject)).toEqual(['You have 6 new jobs today']);
      expect(emails[0]!.html).toContain('Open Job Gateway on your computer to see them.');

      // The same numbers are never told twice, and ones counted from before the last email are not taken.
      expect(await saveDailyCounts(test.db, key, token, { since: null, found: 6, waiting: 2, applied: 3 })).toEqual({ on: true, since: first.toISOString() });
      expect(await sendDailySummaries(test.db, new Date(first.getTime() + minutes(24 * 60)))).toMatchObject({ told: 0 });
    });

    it('does not count website jobs twice when the app keeps a copy of them', async () => {
      const token = await app({ syncKeyHash: 'hash' });
      await job(dave, 'one', new Date(Date.now() - minutes(5)));
      await saveDailyCounts(test.db, key, token, { since: null, found: 4, waiting: 0, applied: 0 });
      await sendDailySummaries(test.db);
      expect(emails.map((email) => email.subject)).toEqual(['You have 4 new jobs today']);
    });

    it('keeps nothing once the owner turns the email off', async () => {
      const token = await app();
      await saveDailyCounts(test.db, key, token, { since: null, found: 6, waiting: 2, applied: 3 });
      await turnOffEmails(test.db, dave, 'daily');
      expect(await test.db.savedGateway.findFirst({ select: { dailyCounts: true } })).toEqual({ dailyCounts: null });
      expect(await saveDailyCounts(test.db, key, token, { since: null, found: 6, waiting: 2, applied: 3 })).toMatchObject({ on: false });
      expect(await test.db.savedGateway.findFirst({ select: { dailyCounts: true } })).toEqual({ dailyCounts: null });
    });
  });

  describe('to many owners', () => {
    /** Ten more owners, and a new job for every owner. */
    async function manyOwners() {
      for (let index = 0; index < 10; index += 1) await signInWithGoogle(test.db, { sub: `owner${String(index)}`, email: `owner${String(index)}@example.com` });
      for (const user of await test.db.user.findMany({ select: { id: true } })) await job(user.id, `job-${user.id}`, new Date(Date.now() - minutes(5)));
    }
    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    /**
     * Brevo holding each answer until a full batch is in flight (or half a second passed, for the last few), then
     * `after()` ms more. The first answer is `firstStatus`. Counts the calls and the most in flight at once.
     */
    function slowBrevo(after: (first: boolean) => number = () => 0, firstStatus = 201) {
      const seen = { open: 0, most: 0, calls: 0 };
      brevo.mockImplementation(async (url: string, init: RequestInit) => {
        seen.calls += 1;
        const first = seen.calls === 1;
        seen.open += 1;
        seen.most = Math.max(seen.most, seen.open);
        for (let waited = 0; seen.open < DAILY_SUMMARY_SENDS_AT_ONCE && waited < 500; waited += 5) await sleep(5);
        await sleep(after(first));
        seen.open -= 1;
        return first && firstStatus !== 201 ? new Response('{"code":"too_many"}', { status: firstStatus }) : sendToBrevo(url, init);
      });
      return seen;
    }
    const restoreBrevo = () => {
      brevo.mockReset();
      brevo.mockImplementation(sendToBrevo);
    };

    it('go out a few at a time, one to each owner, even when two runs meet', async () => {
      await manyOwners();
      const seen = slowBrevo();
      try {
        expect(await sendDailySummaries(test.db)).toEqual({ checked: 12, told: 12 });
        expect(seen.most).toBe(DAILY_SUMMARY_SENDS_AT_ONCE);
        expect(new Set(emails.map((email) => email.to)).size).toBe(12);
        expect(emails).toHaveLength(12);

        // Two runs at once, a day later: still one summary each.
        await test.db.user.updateMany({ data: { dailySentAt: null } });
        emails.length = 0;
        const runs = await Promise.all([sendDailySummaries(test.db), sendDailySummaries(test.db)]);
        expect(runs[0].told + runs[1].told).toBe(12);
        expect(emails.map((email) => email.to).sort()).toEqual([...new Set(emails.map((email) => email.to))].sort());
        expect(emails).toHaveLength(12);
      } finally {
        restoreBrevo();
      }
    });

    it('start no new email after Brevo’s 429, and give that account back', async () => {
      await manyOwners();
      // The 429 answers first; the four other emails in flight answer a little later.
      const seen = slowBrevo((first) => (first ? 0 : 200), 429);
      try {
        // The first five start together; the 429 stops the rest, and the four already sending finish.
        expect(await sendDailySummaries(test.db)).toEqual({ checked: 12, told: DAILY_SUMMARY_SENDS_AT_ONCE - 1 });
        expect(seen.calls).toBe(DAILY_SUMMARY_SENDS_AT_ONCE);
        expect(await test.db.user.count({ where: { dailySentAt: { not: null } } })).toBe(DAILY_SUMMARY_SENDS_AT_ONCE - 1);
      } finally {
        restoreBrevo();
      }
    });

    it('carry on past one owner whose summary fails, and give that account back', async () => {
      await manyOwners();
      const broken = await test.db.user.findFirstOrThrow({ where: { email: 'owner3@example.com' }, select: { id: true } });
      // A database error while counting that one owner's jobs.
      const websiteJob = new Proxy(test.db.websiteJob, {
        get: (target, key, receiver) =>
          key === 'count'
            ? (args: { where?: { userId?: string } }) => (args.where?.userId === broken.id ? Promise.reject(new Error('database is locked')) : target.count(args as never))
            : Reflect.get(target, key, receiver),
      });
      const db = new Proxy(test.db, { get: (target, key, receiver) => (key === 'websiteJob' ? websiteJob : Reflect.get(target, key, receiver)) });
      const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      try {
        expect(await sendDailySummaries(db)).toEqual({ checked: 12, told: 11 });
        expect(emails).toHaveLength(11);
        expect(await test.db.user.findUniqueOrThrow({ where: { id: broken.id }, select: { dailySentAt: true } })).toEqual({ dailySentAt: null });
        expect(logged).toHaveBeenCalledWith('A daily summary failed:', 'database is locked');
      } finally {
        logged.mockRestore();
      }
    });

    it('start no new owner once the deadline passes', async () => {
      await manyOwners();
      const deadline = Date.now() + 300;
      // The first five answer just after the deadline.
      const seen = slowBrevo(() => Math.max(0, deadline - Date.now() + 10));
      try {
        expect(await sendDailySummaries(test.db, new Date(), deadline)).toEqual({ checked: 12, told: DAILY_SUMMARY_SENDS_AT_ONCE });
        expect(seen.calls).toBe(DAILY_SUMMARY_SENDS_AT_ONCE);
        expect(await test.db.user.count({ where: { dailySentAt: { not: null } } })).toBe(DAILY_SUMMARY_SENDS_AT_ONCE);
      } finally {
        restoreBrevo();
      }
    });
  });

  it('runs only for Vercel’s cron, with the secret', async () => {
    const { GET } = await import('@/app/api/cron/daily/route');
    const call = (authorization?: string) => GET(new Request('https://app.example.com/api/cron/daily', { headers: authorization ? { authorization } : {} }));
    expect((await call()).status).toBe(401);
    expect((await call(`Bearer ${'d'.repeat(40)}`)).status).toBe(401);
    expect((await call(`Bearer ${'c'.repeat(40)}`)).status).toBe(200);
    vi.stubEnv('CRON_SECRET', '');
    expect((await call('Bearer ')).status).toBe(401);
  });
});

describe('the settings', () => {
  const settingsRoute = () => import('@/app/api/notifications/route');
  const pushRoute = () => import('@/app/api/notifications/push/route');
  const json = (method: string, body: unknown) => new Request('https://app.example.com/api/notifications', { method, body: JSON.stringify(body) });
  const browser = (endpoint: string) => ({ endpoint, keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) } });

  it('shows the owner’s email switches and push key, and changes the switches', async () => {
    const route = await settingsRoute();
    expect(await (await route.GET()).json()).toEqual({
      data: { email: { available: true, address: 'dave@example.com', drafts: true, daily: true, news: true }, push: { publicKey: VAPID.publicKey, browsers: 0 } },
    });
    const changed = (await (await route.PATCH(json('PATCH', { daily: false }))).json()) as { data: { email: { drafts: boolean; daily: boolean } } };
    expect(changed.data.email).toMatchObject({ drafts: true, daily: false });
    expect((await route.PATCH(json('PATCH', {}))).status).toBe(400);
    expect((await route.PATCH(json('PATCH', { daily: false, userId: chloe }))).status).toBe(400);
  });

  it('are closed while signed out', async () => {
    now.userId = null;
    const route = await settingsRoute();
    expect((await route.GET()).status).toBe(401);
    expect((await (await pushRoute()).POST(json('POST', browser('https://fcm.googleapis.com/fcm/send/a')))).status).toBe(401);
  });

  it('keep a browser for its account, move it when another account signs in there, and keep the newest ten', async () => {
    const route = await pushRoute();
    expect((await route.POST(json('POST', browser('https://fcm.googleapis.com/fcm/send/shared')))).status).toBe(204);
    now.userId = chloe;
    await route.POST(json('POST', browser('https://fcm.googleapis.com/fcm/send/shared')));
    expect(await test.db.pushSubscription.count({ where: { userId: chloe } })).toBe(1);
    expect(await test.db.pushSubscription.count({ where: { userId: dave } })).toBe(0);

    for (let index = 0; index < MAX_BROWSERS + 2; index += 1) await route.POST(json('POST', browser(`https://fcm.googleapis.com/fcm/send/${String(index)}`)));
    expect(await test.db.pushSubscription.count({ where: { userId: chloe } })).toBe(MAX_BROWSERS);
  });

  it('take only the browsers’ push services', async () => {
    const route = await pushRoute();
    for (const endpoint of [
      'https://fcm.googleapis.com/fcm/send/abc',
      'https://updates.push.services.mozilla.com/wpush/v2/abc',
      'https://wns2-par02p.notify.windows.com/w/?token=abc',
      'https://web.push.apple.com/abc',
      'https://api.push.apple.com/3/device/abc',
    ]) {
      expect([endpoint, (await route.POST(json('POST', browser(endpoint)))).status]).toEqual([endpoint, 204]);
    }
    for (const endpoint of [
      'https://example.com/push',
      'https://fcm.googleapis.com.example.com/fcm/send/abc',
      'https://evilfcm.googleapis.com/fcm/send/abc',
      'https://notnotify.windows.com/w/abc',
      'https://push.apple.com.example.com/abc',
      'https://fcm.googleapis.com:8443/fcm/send/abc',
      'https://user@fcm.googleapis.com/fcm/send/abc',
    ]) {
      expect([endpoint, (await route.POST(json('POST', browser(endpoint)))).status]).toEqual([endpoint, 400]);
    }
  });

  it('take only https push addresses, and remove only the account’s own browser', async () => {
    const route = await pushRoute();
    expect((await route.POST(json('POST', browser('http://push.example.com/a')))).status).toBe(400);
    await subscribe(chloe, 'https://fcm.googleapis.com/fcm/send/chloe');
    expect((await route.DELETE(json('DELETE', { endpoint: 'https://fcm.googleapis.com/fcm/send/chloe' }))).status).toBe(204);
    expect(await test.db.pushSubscription.count()).toBe(1);
  });
});

describe('turning emails off from the link', () => {
  const route = () => import('@/app/api/notifications/unsubscribe/route');
  const post = async (query: Record<string, string>, form = false) =>
    (await route()).POST(
      new NextRequest(`https://app.example.com/api/notifications/unsubscribe?${new URLSearchParams(query).toString()}`, {
        method: 'POST',
        ...(form ? { headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: '' } : { body: 'List-Unsubscribe=One-Click' }),
      }),
    );

  it('works with the link’s token, without signing in, for that kind of email only', async () => {
    now.userId = null;
    expect((await post({ u: dave, k: 'daily', t: unsubscribeToken(dave, 'daily') })).status).toBe(204);
    expect(await test.db.user.findUnique({ where: { id: dave }, select: { emailDrafts: true, emailDaily: true } })).toEqual({ emailDrafts: true, emailDaily: false });
  });

  it('refuses a token for another account or another kind', async () => {
    expect((await post({ u: chloe, k: 'daily', t: unsubscribeToken(dave, 'daily') })).status).toBe(400);
    expect((await post({ u: dave, k: 'drafts', t: unsubscribeToken(dave, 'daily') })).status).toBe(400);
    expect((await post({ u: dave, k: 'daily', t: 'short' })).status).toBe(400);
    expect(await test.db.user.count({ where: { OR: [{ emailDrafts: false }, { emailDaily: false }] } })).toBe(0);
  });

  it('sends the page’s own button back to the page', async () => {
    const response = await post({ u: dave, k: 'drafts', t: unsubscribeToken(dave, 'drafts'), from: 'page' }, true);
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('https://app.example.com/unsubscribe?done=drafts');
  });

  it('is reachable signed out, while the settings are not', async () => {
    const open = async (path: string, method = 'GET') => (await proxy(new NextRequest(`https://app.example.com${path}`, { method }))).status;
    expect(await open('/unsubscribe?u=x')).toBe(200);
    expect(await open('/api/notifications/unsubscribe', 'POST')).toBe(200);
    expect(await open('/api/cron/daily')).toBe(200);
    expect(await open('/api/notifications')).toBe(401);
    expect(await open('/api/notifications/push', 'POST')).toBe(401);
  });
});

describe('the test button', () => {
  const route = () => import('@/app/api/notifications/test/route');

  it('sends to the owner once a minute at most', async () => {
    await subscribe(dave, 'https://fcm.googleapis.com/fcm/send/dave');
    const first = await (await route()).POST();
    expect(await first.json()).toEqual({ data: { emailed: true, pushed: 1 } });
    expect((await (await route()).POST()).status).toBe(429);
    expect(emails.map((email) => email.to)).toEqual(['dave@example.com']);
  });

  it('says when nothing is set up', async () => {
    vi.stubEnv('BREVO_API_KEY', '');
    vi.stubEnv('VAPID_PRIVATE_KEY', '');
    expect((await (await route()).POST()).status).toBe(503);
  });
});

describe('a link opened while signed out', () => {
  it('goes to sign-in remembering the page, and only pages of this site are kept', async () => {
    const { safeNext } = await import('@/lib/oauth-state');
    now.userId = null;
    const response = await proxy(new NextRequest('https://app.example.com/agent?x=1#approval'));
    expect(response.headers.get('location')).toBe('https://app.example.com/login?next=%2Fagent%3Fx%3D1');
    expect((await proxy(new NextRequest('https://app.example.com/'))).headers.get('location')).toBe('https://app.example.com/login');
    expect(['/agent#approval', '/jobs?status=new'].map(safeNext)).toEqual(['/agent#approval', '/jobs?status=new']);
    expect(['//evil.example.com', '/\\evil.example.com', 'https://evil.example.com', '/login', '/api/notifications', 'agent', '/a\nb', 42].map(safeNext)).toEqual(Array(8).fill(null));
  });
});

describe('how the emails look', () => {
  it('come with the site’s top bar and logo, where each draft goes, and the settings link', async () => {
    await waitingDraft(dave, 'Backend engineer');
    await noticeWaitingDrafts(test.db, dave);
    const html = emails[0]!.html;
    expect(html).toContain('src="https://app.example.com/brand/jg-mark-email.png" width="36" height="24"');
    expect(html).toContain('A draft is waiting for you');
    // The red line under the top bar: this one needs the owner.
    expect(html).toContain('border-top:3px solid #e60012');
    // The whole row is one link, address included, so mail apps do not turn the address blue.
    expect(html).toMatch(/<a href="https:\/\/app\.example\.com\/agent#approval"[^>]*>Backend engineer at Kora<br><span[^>]*>By email to hr@example\.com<\/span><\/a>/);
    expect(html).toContain('href="https://app.example.com/agent#notifications"');
    expect(html).toContain('#e60012');
  });

  it('list the day’s new jobs with where they were found, and what was applied to', async () => {
    for (const [name, status] of [['one', 'new'], ['two', 'new'], ['three', 'applied']] as const) {
      await test.db.websiteJob.create({
        data: { userId: dave, createdBy: 'agent', url: `https://www.${name}.example.com/job`, text: name, dedupeKey: name, status, statusChangedAt: new Date(), extracted: { role: `Role ${name}` } },
      });
    }
    await sendDailySummaries(test.db);
    const html = emails[0]!.html;
    expect(emails[0]!.subject).toBe('Your agent found 2 new jobs today');
    const one = await test.db.websiteJob.findFirstOrThrow({ where: { userId: dave, text: 'one' } });
    expect(html).toContain(`href="https://app.example.com/jobs?status=new&amp;job=${one.id}"`);
    expect(html).toContain('Role one');
    expect(html).toContain('one.example.com');
    expect(html).not.toContain('border-top:3px solid');
    expect(html).not.toContain('Role three');
    expect(html).toMatch(/Applied<\/span><br><span[^>]*>1</);
  });
});

describe('news and updates', () => {
  const form = { ...EMPTY_ANNOUNCEMENT, headline: 'New in Job Gateway', intro: 'Emails when your agent needs you.', added: 'Draft emails\n\nA daily summary', desktopVersion: '0.3.0' };

  it('read the form: one item a line, and an empty version or link is none', () => {
    const text = announcementFromForm(announcementFormSchema.parse(form));
    expect(text).toEqual({ headline: 'New in Job Gateway', intro: 'Emails when your agent needs you.', added: ['Draft emails', 'A daily summary'], fixed: [], desktopVersion: '0.3.0', notesUrl: null });
    expect(announcementFormSchema.safeParse({ ...form, added: '', fixed: '' }).success).toBe(false);
    expect(announcementFormSchema.safeParse({ ...form, desktopVersion: 'v3' }).success).toBe(false);
    expect(announcementFormSchema.safeParse({ ...form, notesUrl: 'http://example.com' }).success).toBe(false);
  });

  it('tell only gateway owners to update the desktop app', () => {
    const text = announcementFromForm(announcementFormSchema.parse(form));
    const withGateway = announcementNotice(text, { hasGateway: true });
    const without = announcementNotice(text, { hasGateway: false });
    const parts = (notice: typeof without) => notice.email.blocks.flatMap((block) => (block.kind === 'part' ? [block.title] : []));
    expect(parts(withGateway)).toEqual(['Desktop app 0.3.0 is ready', 'New', 'Need help?']);
    expect(parts(without)).toEqual(['New', 'Need help?']);
    expect(withGateway.email.preheader).toBe('Desktop app 0.3.0 is ready. Here is what changed.');
  });

  it('end with how to reach the owner, and send nobody to GitHub', () => {
    const { email } = announcementNotice(announcementFromForm(announcementFormSchema.parse(form)), { hasGateway: false });
    const html = renderEmail(email, { site: 'https://app.example.com', unsubscribe: 'https://app.example.com/unsubscribe', settings: 'https://app.example.com/agent' });
    expect(html).toContain('href="mailto:dav3onchain@gmail.com?subject=Job%20Gateway%20help"');
    expect(html).toContain('href="https://x.com/dav3onX"');
    const owner = renderEmail(announcementNotice(announcementFromForm(announcementFormSchema.parse(form)), { hasGateway: true }).email, { site: 'https://app.example.com', unsubscribe: 'https://app.example.com/unsubscribe', settings: 'https://app.example.com/agent' });
    expect(owner).toMatch(/href="[^"]+\/versions"[^>]*>Get the app</);
    expect(owner).not.toContain('github.com');
  });

  it('go out with the daily run within the day’s budget, once each, by email only, and skip who turned them off', async () => {
    await subscribe(dave, 'https://fcm.googleapis.com/fcm/send/dave');
    await test.db.user.update({ where: { id: chloe }, data: { emailNews: false } });
    await signInWithGoogle(test.db, { sub: 'ben', email: 'ben@example.com' });
    const id = await createAnnouncement(test.db, announcementFromForm(announcementFormSchema.parse(form)), dave);
    // Someone who joined after it was written does not get it.
    await new Promise((resolve) => setTimeout(resolve, 5));
    await signInWithGoogle(test.db, { sub: 'late', email: 'late@example.com' });

    expect(await sendAnnouncements(test.db, 1)).toBe(1);
    expect(await latestAnnouncement(test.db)).toMatchObject({ id, sent: 1, waiting: 1 });
    expect(await sendAnnouncements(test.db, 10)).toBe(1);
    expect(await sendAnnouncements(test.db, 10)).toBe(0);
    expect(emails.map((email) => email.to).sort()).toEqual(['ben@example.com', 'dave@example.com']);
    expect(emails[0]!.subject).toBe('New in Job Gateway');
    expect(emails[0]!.headers['List-Unsubscribe']).toContain('k=news');
    expect(pushes.sent).toHaveLength(0);
  });

  it('give the account back when its email fails, and stop at Brevo’s sending limit', async () => {
    await createAnnouncement(test.db, announcementFromForm(announcementFormSchema.parse(form)), dave);
    brevo.mockImplementationOnce(() => Promise.resolve(new Response('{"code":"failed"}', { status: 500 })));
    expect(await sendAnnouncements(test.db, 1)).toBe(0);
    expect(await latestAnnouncement(test.db)).toMatchObject({ sent: 0, waiting: 2 });
    brevo.mockImplementation(() => Promise.resolve(new Response('{"code":"too_many"}', { status: 429 })));
    try {
      expect(await sendAnnouncements(test.db, 10)).toBe(0);
      expect(brevo).toHaveBeenCalledTimes(2);
    } finally {
      brevo.mockReset();
      brevo.mockImplementation(sendToBrevo);
    }
    expect(await latestAnnouncement(test.db)).toMatchObject({ sent: 0, waiting: 2 });
    expect(await sendAnnouncements(test.db, 10)).toBe(2);
  });

  it('send the cron’s leftover budget after the summaries', async () => {
    await createAnnouncement(test.db, announcementFromForm(announcementFormSchema.parse(form)), dave);
    const { GET } = await import('@/app/api/cron/daily/route');
    const response = await GET(new Request('https://app.example.com/api/cron/daily', { headers: { Authorization: `Bearer ${'c'.repeat(40)}` } }));
    expect(await response.json()).toEqual({ data: { checked: 2, told: 0, news: 2, screenshots: { expired: 0, orphans: 0 } } });
  });

  it('turn off from their own link', async () => {
    now.userId = null;
    const { POST } = await import('@/app/api/notifications/unsubscribe/route');
    const query = new URLSearchParams({ u: dave, k: 'news', t: unsubscribeToken(dave, 'news') });
    expect((await POST(new NextRequest(`https://app.example.com/api/notifications/unsubscribe?${query.toString()}`, { method: 'POST', body: 'List-Unsubscribe=One-Click' }))).status).toBe(204);
    expect(await test.db.user.findUnique({ where: { id: dave }, select: { emailDrafts: true, emailDaily: true, emailNews: true } })).toEqual({ emailDrafts: true, emailDaily: true, emailNews: false });
  });
});
