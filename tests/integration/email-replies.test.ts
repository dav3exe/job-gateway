import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import { ImapFlow } from 'imapflow';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { EmailReplyService } from '../../src/email/email-reply.service.js';
import { signInProblem } from '../../src/email/imap.js';
import { encrypt } from '../../src/lib/crypto.js';
import { GatewayEvents } from '../../src/lib/events.js';
import { createJobBodySchema } from '../../src/schemas/api.schema.js';
import { EmailAccountService } from '../../src/services/email-account.service.js';
import { ExpectedReplyService } from '../../src/services/expected-reply.service.js';
import { JobQueryService } from '../../src/services/job-query.service.js';
import { silentLogger } from '../helpers/fixtures.js';
import { TestMailServer, type TestMail } from '../helpers/mail-server.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const OWNER_KEY = 'owner-key-0123456789-0123456789-0123456789';
const AGENT_KEY = 'agent-key-0123456789-0123456789-0123456789';
const OWNER = { Authorization: `Bearer ${OWNER_KEY}` };
const AGENT = { Authorization: `Bearer ${AGENT_KEY}` };
const KEY = Buffer.alloc(32, 7);
const DAY = 86_400_000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY);
/** Mail servers keep whole seconds. */
const seconds = (date: Date) => new Date(Math.floor(date.getTime() / 1000) * 1000);

const replyList = z.object({
  data: z.strictObject({
    items: z.array(
      z.strictObject({
        id: z.string(),
        fromName: z.string().nullable(),
        fromAddress: z.string().nullable(),
        subject: z.string().nullable(),
        text: z.string().nullable(),
        receivedAt: z.iso.datetime(),
        asked: z.boolean(),
        unmatched: z.literal(true).optional(),
        remembers: z.boolean().optional(),
        jobs: z.array(z.strictObject({ jobId: z.string(), title: z.string().nullable(), company: z.string().nullable(), status: z.string(), outcome: z.string().nullable(), appliedAt: z.string().nullable() })),
      }),
    ),
    total: z.number(),
    needCompany: z.array(z.strictObject({ jobId: z.string(), title: z.string().nullable() })),
  }),
});
const reported = z.object({ data: z.strictObject({ changed: z.boolean(), tellOwner: z.boolean(), job: z.object({ id: z.string(), status: z.string(), outcome: z.string().nullable(), outcomeAt: z.string().nullable() }).nullable() }) });
const expectedList = z.object({
  data: z.strictObject({
    items: z.array(z.strictObject({ jobId: z.string(), company: z.string().nullable(), title: z.string().nullable(), appliedAt: z.iso.datetime(), appliedWith: z.string().nullable(), search: z.string() })),
  }),
});
const historyBody = z.object({ data: z.object({ items: z.array(z.object({ type: z.string(), to: z.string().nullable(), by: z.string().nullable(), at: z.string(), email: z.object({ from: z.string().nullable(), subject: z.string().nullable(), receivedAt: z.string() }).nullable() })) }) });

let db: TestDb;
let app: Express;
let mail: TestMailServer;
let port: number;
let jobs: JobQueryService;
let replies: EmailReplyService;
let accounts: EmailAccountService;
let found: number[];

/** The real mail library, pointed at the test mail server. */
class LocalReplies extends EmailReplyService {
  protected override async connect(): Promise<ImapFlow> {
    const client = new ImapFlow({ host: '127.0.0.1', port, secure: false, doSTARTTLS: false, auth: { user: 'owner', pass: 'not-a-real-password' }, logger: false });
    try {
      await client.connect();
    } catch (error) {
      throw new Error(signInProblem(error), { cause: error });
    }
    return client;
  }
}

beforeEach(async () => {
  db = createTestDb();
  mail = new TestMailServer();
  port = await mail.start();
  const events = new GatewayEvents();
  found = [];
  events.on('replies.new', ({ count }) => found.push(count));
  jobs = new JobQueryService(db.prisma);
  replies = new LocalReplies(db.prisma, new ExpectedReplyService(db.prisma), KEY, silentLogger, events);
  accounts = new EmailAccountService(db.prisma, { encryptionKey: KEY, defaultSenders: ['alerts@jobs.example'] });
  app = createApp({
    prisma: db.prisma,
    whatsapp: { status: () => 'open', logout: () => Promise.resolve() },
    apiKey: OWNER_KEY,
    agentApiKey: AGENT_KEY,
    logger: silentLogger,
    mediaDir: join(tmpdir(), 'wag-replies-media-unused'),
    events,
    emailAccounts: accounts,
  });
});

afterEach(async () => {
  await mail.stop();
  await db.cleanup();
});

const addInbox = (address = 'owner@example.com', checkReplies = true, checkUnnamed = true) =>
  db.prisma.emailAccount.create({ data: { address, host: 'imap.example.com', password: encrypt('not-a-real-password', KEY), senders: 'alerts@jobs.example', enabled: false, checkReplies, checkUnnamed } });

let count = 0;
async function applied(company: string | null, { title = 'Registered Nurse', days = 10, ...fields }: Record<string, unknown> & { title?: string; days?: number } = {}): Promise<string> {
  count += 1;
  const body = createJobBodySchema.parse({ url: `https://board.example/${String(count)}`, title, description: `${title} listing ${String(count)} with ${String(company)}, long enough.`, ...(company ? { company } : {}), ...fields });
  const { job } = await jobs.create(body, 'agent');
  await jobs.update(job.id, { status: job.kind === 'opportunity' ? 'contacted' : 'applied' }, 'agent', daysAgo(days));
  return job.id;
}

const email = (fields: Partial<TestMail> = {}): TestMail => ({
  from: 'dana@maplegrovehospital.org',
  name: 'Dana Reed',
  subject: 'Your application',
  text: 'Hello, we would like to invite you to an interview on Tuesday.',
  at: seconds(daysAgo(2)),
  ...fields,
});

const list = async () => replyList.parse((await request(app).get('/api/replies').set(AGENT).expect(200)).body).data;
const answer = async (id: string, body: Record<string, unknown>, status = 200) => (await request(app).post(`/api/replies/${id}/report`).set(AGENT).send(body).expect(status)).body as unknown;
const historyOf = async (id: string) => historyBody.parse((await request(app).get(`/api/jobs/${id}/history`).set(OWNER).expect(200)).body).data.items;
/** The step read from an email. */
const fromEmail = async (id: string) => (await historyOf(id)).find((step) => step.email !== null);
const expected = async () => expectedList.parse((await request(app).get('/api/replies/expected').set(OWNER).expect(200)).body).data.items;

describe('finding replies', () => {
  it('finds an answer, records what the agent says it means, and keeps where it came from but not its text', async () => {
    await addInbox();
    const job = await applied('Maple Grove Hospital');
    const sent = email();
    mail.add(sent);
    expect(await replies.checkAll()).toBe(1);
    expect(found).toEqual([1]);

    const waiting = await list();
    expect(waiting.total).toBe(1);
    expect(waiting.items[0]).toMatchObject({ fromName: 'Dana Reed', subject: 'Your application', asked: false, receivedAt: sent.at.toISOString(), jobs: [{ jobId: job, company: 'Maple Grove Hospital', status: 'applied' }] });
    expect(waiting.items[0]?.text).toContain('interview on Tuesday');

    const id = waiting.items[0]?.id ?? '';
    const result = reported.parse(await answer(id, { result: 'interview', jobId: job })).data;
    expect(result).toMatchObject({ changed: true, tellOwner: true, job: { status: 'applied', outcome: 'interview', outcomeAt: sent.at.toISOString() } });
    expect(await fromEmail(job)).toEqual({ type: 'outcome', to: 'interview', by: 'agent', at: sent.at.toISOString(), email: { from: 'Dana Reed', subject: 'Your application', receivedAt: sent.at.toISOString() } });
    expect(await db.prisma.emailReply.findUniqueOrThrow({ where: { id } })).toMatchObject({ state: 'answered', text: null, jobId: job });
    expect((await list()).total).toBe(0);
    await answer(id, { result: 'offer', jobId: job }, 409);
  });

  it('opens folders read only, looks in spam too, and never downloads an email that does not match', async () => {
    await addInbox();
    await applied('Maple Grove Hospital');
    mail.add(email({ from: 'aunt@family.example', name: 'Aunt May', subject: 'Dinner on Sunday', text: 'Bring the interview suit.' }));
    mail.add(email({ from: 'bank@bank.example', subject: 'Your statement', text: 'Account details inside.' }));
    mail.add(email({ subject: 'About the nurse role' }), 'Junk');
    mail.add(email({ subject: 'Filed away' }), 'Archive');
    expect(await replies.checkAll()).toBe(1);
    expect(mail.opened).toEqual(['Junk:1']);
    expect(mail.commands.some((command) => /> (SELECT|STORE|UID STORE|COPY|MOVE|UID MOVE|APPEND|EXPUNGE)/i.test(command))).toBe(false);
    expect(mail.commands.filter((command) => /EXAMINE/.test(command))).toHaveLength(2);
  });

  it('finds a company inside an email from a hiring system, and passes over other companies', async () => {
    await addInbox(undefined, true, false);
    const job = await applied('Lakeside Dental Group', { title: 'Receptionist' });
    mail.add(email({ from: 'no-reply@us.greenhouse-mail.io', name: 'Hiring', subject: 'Thank you for applying', text: 'We received your application to Lakeside Dental Group.' }));
    mail.add(email({ from: 'no-reply@us.greenhouse-mail.io', name: 'Hiring', subject: 'Thank you for applying', text: 'We received your application to Pinecrest.' }));
    expect(await replies.checkAll()).toBe(1);
    expect((await list()).items[0]?.jobs.map((item) => item.jobId)).toEqual([job]);
    expect(mail.opened).toEqual(['INBOX:1']);
  });

  it.each([['Acme Labs', 'AcmeLabs'], ['AcmeLabs', 'Acme Labs']])('finds %s written as %s in the sender, the subject or the text', async (saved, written) => {
    await addInbox(undefined, true, false);
    await applied(saved);
    const system = { from: 'no-reply@us.greenhouse-mail.io', name: 'Hiring', subject: 'An update', text: 'We chose other candidates.' };
    mail.add(email({ ...system, name: written }));
    mail.add(email({ ...system, from: 'x@y.example', subject: `Your application to ${written}` }));
    mail.add(email({ ...system, text: `Thank you for applying to ${written}.` }));
    mail.add(email({ ...system, text: 'Thank you for applying to Pinecrest.' }));
    expect(await replies.checkAll()).toBe(3);
    expect(mail.opened).toEqual(['INBOX:1', 'INBOX:2', 'INBOX:3']);
  });

  it('looks once more at emails passed over before names matched without their spaces', async () => {
    await addInbox();
    await applied('Acme Labs');
    mail.add(email({ from: 'no-reply@us.greenhouse-mail.io', name: 'AcmeLabs' }));
    await replies.checkAll();
    // As the gateway left it before: passed over, and only its fingerprint kept.
    await db.prisma.emailReply.updateMany({ data: { state: 'ignored', fromName: null, fromAddress: null, subject: null, text: null, candidates: [] } });
    expect(await replies.checkAll()).toBe(0);
    await db.prisma.$executeRawUnsafe(readFileSync('prisma/migrations/20270101120000_recheck_passed_over_replies/migration.sql', 'utf8'));
    expect(await replies.checkAll()).toBe(1);
  });

  it('offers an email once: not again at the next check, from spam, or after it was passed over', async () => {
    await addInbox();
    await applied('Bright', { title: 'Sales Associate' });
    mail.add(email({ from: 'hr@bright.example.net', subject: 'Bright interview', messageId: '<same@test.invalid>' }));
    mail.add(email({ from: 'club@paint.example', subject: 'A bright idea', text: 'Paint with us.' }));
    expect(await replies.checkAll()).toBe(1);
    expect(mail.opened).toEqual(['INBOX:1', 'INBOX:2']);
    mail.add(email({ from: 'hr@bright.example.net', subject: 'Bright interview', messageId: '<same@test.invalid>' }), 'Junk');
    expect(await replies.checkAll()).toBe(0);
    expect(mail.opened).toEqual(['INBOX:1', 'INBOX:2']);
    expect(await db.prisma.emailReply.findFirstOrThrow({ where: { state: 'ignored' } })).toMatchObject({ fromAddress: null, subject: null, text: null });
  });

  it('never offers sign-in codes, job alerts or links that could be opened', async () => {
    await addInbox();
    await applied('Maple Grove Hospital');
    mail.add(email({ subject: 'Your verification code', text: '123456' }));
    mail.add(email({ from: 'alerts@jobs.example', subject: 'Maple Grove Hospital wants an interview' }));
    mail.add(email({ from: 'owner@example.com', subject: 'Notes on Maple Grove Hospital' }));
    mail.add(email({ text: 'Pick a time: https://calendar.example.com/book?token=secret-token' }));
    expect(await replies.checkAll()).toBe(1);
    const [item] = (await list()).items;
    expect(item?.text).toBe('Pick a time: [link to calendar.example.com]');
    expect(mail.opened).toEqual(['INBOX:4']);
  });

  it('does not open an inbox that is off, or when nobody is expected to write', async () => {
    await addInbox('off@example.com', false);
    await applied('Maple Grove Hospital');
    await replies.checkAll();
    expect(mail.commands).toEqual([]);
    await addInbox('on@example.com');
    await db.prisma.jobPost.updateMany({ data: { outcome: 'offer' } });
    await replies.checkAll();
    expect(mail.commands).toEqual([]);
  });

  it('keeps going past 120 days of applications and more companies than fit in one search', async () => {
    await addInbox();
    await applied('Old Company Here', { days: 121 });
    for (let at = 0; at < 45; at += 1) await applied(`Company Number${String(at)} Group`);
    mail.add(email({ from: 'x@y.example', subject: 'Interview with Company Number44 Group' }));
    mail.add(email({ from: 'x@y.example', subject: 'Interview with Old Company Here' }));
    expect(await replies.checkAll()).toBe(1);
    expect(mail.commands.filter((command) => command.includes('SEARCH')).every((command) => command.length < 4000)).toBe(true);
  });

  it('says why a check failed on the inbox, and clears it when the next one works', async () => {
    const inbox = await addInbox();
    await applied('Maple Grove Hospital');
    mail.refuseLogin = true;
    expect(await replies.checkAll()).toBe(0);
    expect((await accounts.get(inbox.id)).repliesError).toBe("Can't sign in. Your app password may have changed.");
    mail.refuseLogin = false;
    await replies.checkAll();
    expect(await accounts.get(inbox.id)).toMatchObject({ repliesError: null, lastError: null, lastCheckedAt: null });
    expect((await accounts.get(inbox.id)).repliesCheckedAt).not.toBeNull();
  });

  it('takes accents in a company name', async () => {
    await addInbox();
    await applied('Café Été Montréal');
    mail.add(email({ from: 'a@b.example', name: 'Café Été Montréal'.normalize('NFC'), subject: 'Interview' }));
    expect(await replies.checkAll()).toBe(1);
  });
});

describe('which inbox is searched', () => {
  it('looks only in the inbox applied with, once it is known', async () => {
    await addInbox('first@example.com', false);
    await addInbox('second@gmail.com');
    const job = await applied('Maple Grove Hospital');
    expect(await expected()).toMatchObject([{ company: 'Maple Grove Hospital', appliedWith: null, search: 'every_inbox' }]);
    const say = (body: object, status = 200) => request(app).put(`/api/jobs/${job}/reply-clues`).set(AGENT).send(body).expect(status);

    await say({ appliedWith: 'First@Example.com' });
    expect(await expected()).toMatchObject([{ appliedWith: 'first@example.com', search: 'not_checked' }]);
    mail.add(email());
    expect(await replies.checkAll()).toBe(0);
    expect(mail.commands).toEqual([]);

    await say({ appliedWith: 'se.cond+jobs@googlemail.com' });
    expect(await expected()).toMatchObject([{ search: 'applied_inbox' }]);
    expect(await replies.checkAll()).toBe(1);

    await say({ appliedWith: 'elsewhere@example.net' });
    expect(await expected()).toMatchObject([{ search: 'not_added' }]);
    await say({ appliedWith: 'not an address' }, 400);
    await say({}, 400);
  });

  it('takes the address from the Email field of the form, never a referee\'s', async () => {
    const job = await applied('Maple Grove Hospital');
    const capture = { stage: 'before_submit', draftVersion: 1, pageUrl: 'https://apply.maplegrove.example/form' };
    await db.prisma.applicationCapture.create({ data: { ...capture, jobId: job, fields: [{ label: 'Referee email', value: 'boss@old.example' }, { label: 'Email address *', value: 'Owner@Example.com' }] } });
    expect(await expected()).toMatchObject([{ appliedWith: 'owner@example.com' }]);
  });

  it('uses clues the agent adds, and looks again at emails passed over before', async () => {
    await addInbox();
    const job = await applied('Bright', { title: 'Sales Associate' });
    mail.add(email({ from: 'team@parent.example', name: 'Bright', subject: 'Hello there', text: 'Are you free this week?' }));
    expect(await replies.checkAll()).toBe(0);
    const clues = (replyClues: string[], status: number) => request(app).put(`/api/jobs/${job}/reply-clues`).set(AGENT).send({ replyClues }).expect(status);
    await clues(['gmail.com'], 400);
    await clues(['team@parent.example'], 200);
    expect(await replies.checkAll()).toBe(1);
  });

  it('asks the agent for a company nobody named', async () => {
    const job = await applied(null, { title: 'Forklift Driver' });
    expect((await list()).needCompany).toEqual([{ jobId: job, title: 'Forklift Driver' }]);
    expect(await expected()).toMatchObject([{ company: null, title: 'Forklift Driver' }]);
  });
});

describe('answering replies', () => {
  async function oneReply(company = 'Maple Grove Hospital', fields: Record<string, unknown> = {}) {
    const job = await applied(company, fields);
    mail.add(email({ from: 'x@y.example', subject: `${company} interview` }));
    await replies.checkAll();
    return { job, id: (await list()).items[0]?.id ?? '' };
  }

  it.each(['receipt', 'not_related'])('keeps nothing of an email that is %s', async (result) => {
    await addInbox();
    const { job, id } = await oneReply();
    expect(reported.parse(await answer(id, { result })).data).toEqual({ changed: false, tellOwner: false, job: null });
    expect(await db.prisma.emailReply.findUniqueOrThrow({ where: { id } })).toMatchObject({ state: 'answered', result, fromName: null, fromAddress: null, subject: null, text: null, candidates: [], jobId: null });
    expect((await jobs.get(job)).outcome).toBeNull();
    expect(await replies.checkAll()).toBe(0);
  });

  it('keeps an unsure one listed without waking the agent for it again', async () => {
    await addInbox();
    const { job, id } = await oneReply();
    expect(reported.parse(await answer(id, { result: 'unsure' })).data.tellOwner).toBe(true);
    expect(await list()).toMatchObject({ total: 0, items: [{ id, asked: true }] });
    expect(reported.parse(await answer(id, { result: 'not_selected', jobId: job })).data).toMatchObject({ changed: true, job: { outcome: 'not_selected' } });
  });

  it('never replaces something newer, or an interview with a plain reply', async () => {
    await addInbox();
    const { job, id } = await oneReply();
    await jobs.setOutcome(job, { outcome: 'offer' }, 'owner');
    expect(reported.parse(await answer(id, { result: 'interview', jobId: job })).data).toMatchObject({ changed: false, job: { outcome: 'offer' } });

    const second = await oneReply('Lakeside Dental Group');
    await jobs.setOutcome(second.job, { outcome: 'interview', at: daysAgo(5) }, 'owner');
    expect(reported.parse(await answer(second.id, { result: 'replied', jobId: second.job })).data).toMatchObject({ changed: false, job: { outcome: 'interview' } });
  });

  it("sets a lead's status when it answers", async () => {
    await addInbox();
    const { job, id } = await oneReply('Maple Grove Hospital', { kind: 'opportunity', contact: 'x@y.example' });
    expect(reported.parse(await answer(id, { result: 'replied', jobId: job })).data).toMatchObject({ changed: true, job: { status: 'replied', outcome: null } });
    expect(await fromEmail(job)).toMatchObject({ type: 'status', to: 'replied', email: { from: 'Dana Reed' } });
  });

  it('refuses an outcome with no job, a job never applied to, and an unknown email', async () => {
    await addInbox();
    const { id } = await oneReply();
    await answer(id, { result: 'offer' }, 400);
    await answer(id, { result: 'offer', jobId: 'missing' }, 404);
    const other = await jobs.create(createJobBodySchema.parse({ url: 'https://board.example/new', title: 'New', description: 'Another listing, long enough to keep.' }), 'agent');
    await answer(id, { result: 'offer', jobId: other.job.id }, 409);
    await answer('missing', { result: 'receipt' }, 404);
    expect((await list()).total).toBe(1);
  });

  it('forgets an email nobody answered in 30 days, and does not offer it again', async () => {
    await addInbox();
    const { id } = await oneReply();
    await db.prisma.emailReply.update({ where: { id }, data: { foundAt: daysAgo(31) } });
    expect(await replies.checkAll()).toBe(0);
    expect(await list()).toMatchObject({ total: 0, items: [] });
    expect(await db.prisma.emailReply.findUniqueOrThrow({ where: { id } })).toMatchObject({ state: 'ignored', text: null, subject: null });
  });

  it.each(['turned off', 'removed'])('takes unanswered emails away from the agent when the inbox is %s, and keeps recorded ones', async (how) => {
    const inbox = await addInbox();
    const first = await oneReply();
    await answer(first.id, { result: 'interview', jobId: first.job });
    await oneReply('Lakeside Dental Group');
    if (how === 'removed') await accounts.remove(inbox.id);
    else await accounts.update(inbox.id, { checkReplies: false });
    expect((await list()).items).toEqual([]);
    expect((await fromEmail(first.job))?.email).toMatchObject({ from: 'Dana Reed' });
  });
});

describe('emails that name no company', () => {
  const unnamed = () => email({ from: 'no-reply@us.greenhouse-mail.io', name: 'Northwind Talent', subject: 'An update', text: 'We chose other candidates for the Receptionist position.' });
  const choose = (id: string, jobId: string | null, status = 200) => request(app).put(`/api/replies/${id}/job`).set(AGENT).send({ jobId }).expect(status);

  it('are read unless the owner turns it off, and only the owner can', async () => {
    const inbox = await addInbox();
    await applied('Lakeside Dental Group', { title: 'Receptionist' });
    await request(app).patch(`/api/email-accounts/${inbox.id}`).set(AGENT).send({ checkUnnamed: false }).expect(403);
    mail.add(unnamed());
    expect(await replies.checkAll()).toBe(1);
    const waiting = await list();
    expect(waiting).toMatchObject({ total: 1, items: [{ unmatched: true, remembers: true, jobs: [{ company: 'Lakeside Dental Group' }] }] });

    // Unsure which job it is about: it stays unmatched, and no longer wakes the agent.
    await answer(waiting.items[0]?.id ?? '', { result: 'unsure' });
    expect(await list()).toMatchObject({ total: 0, items: [{ unmatched: true, asked: true }] });

    await accounts.update(inbox.id, { checkUnnamed: false });
    expect((await list()).items).toEqual([]);
    const opened = mail.opened.length;
    await replies.checkAll();
    expect(mail.opened).toHaveLength(opened);
  });

  it('go to the job the agent chooses, or answers for', async () => {
    await addInbox();
    await applied('Pinecrest Logistics', { title: 'Driver' });
    const job = await applied('Lakeside Dental Group', { title: 'Receptionist' });
    mail.add(unnamed());
    await replies.checkAll();
    const id = (await list()).items[0]?.id ?? '';
    await choose(id, 'missing', 404);
    await choose(id, job);
    const [matched] = (await list()).items;
    expect(matched).toMatchObject({ id, jobs: [{ jobId: job }] });
    expect(matched?.unmatched).toBeUndefined();

    // Not about that job after all.
    await choose(id, null);
    expect((await list()).items).toMatchObject([{ id, unmatched: true, jobs: [] }]);

    // The answer alone says which job it is about.
    await answer(id, { result: 'not_selected', jobId: job });
    expect((await jobs.get(job)).outcome).toBe('not_selected');
  });

  it('remembers who sent a confirmation', async () => {
    await addInbox();
    const job = await applied('Lakeside Dental Group');
    mail.add(email({ from: 'people@parent.example', subject: 'Lakeside Dental Group: application received' }));
    await replies.checkAll();
    await answer((await list()).items[0]?.id ?? '', { result: 'receipt', jobId: job });
    mail.add(email({ from: 'people@parent.example', subject: 'Hello', text: 'Are you free this week?' }));
    expect(await replies.checkAll()).toBe(1);
  });
});

describe('who may see what', () => {
  it('keeps the inboxes and the list of who is expected for the owner', async () => {
    await request(app).get('/api/replies/expected').set(AGENT).expect(403);
    await request(app).get('/api/email-accounts').set(AGENT).expect(403);
    await addInbox('private-address@example.com');
    await applied('Maple Grove Hospital');
    mail.add(email());
    await replies.checkAll();
    expect(JSON.stringify(await list())).not.toContain('private-address');
  });

  it('is off for a new inbox until the owner turns it on, and then searches at once', async () => {
    const asked: string[] = [];
    const service = new EmailAccountService(db.prisma, { encryptionKey: KEY, defaultSenders: ['a@b.example'], onRepliesChange: (id) => asked.push(id) });
    const inbox = await service.create({ address: 'new@gmail.com', password: 'not-a-real-password' });
    expect(inbox.checkReplies).toBe(false);
    expect(asked).toEqual([]);
    await service.update(inbox.id, { checkReplies: true });
    await service.update(inbox.id, { senders: ['c@d.example'] });
    expect(asked).toEqual([inbox.id]);
    await service.update(inbox.id, { password: 'not-a-real-password-2' });
    expect(asked).toHaveLength(2);
  });
});
