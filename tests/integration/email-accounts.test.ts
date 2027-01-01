import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { EmailAlertService } from '../../src/email/email-alert.service.js';
import { decrypt, encrypt } from '../../src/lib/crypto.js';
import { GatewayEvents } from '../../src/lib/events.js';
import { EmailAccountService, MAX_EMAIL_ACCOUNTS } from '../../src/services/email-account.service.js';
import { JobQueryService } from '../../src/services/job-query.service.js';
import { silentLogger } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const OWNER_KEY = 'owner-key-0123456789-0123456789-0123456789';
const AGENT_KEY = 'agent-key-0123456789-0123456789-0123456789';
const OWNER = { Authorization: `Bearer ${OWNER_KEY}` };
const AGENT = { Authorization: `Bearer ${AGENT_KEY}` };
const KEY = Buffer.alloc(32, 7);
const DEFAULT_SENDERS = ['jobalerts-noreply@linkedin.com', 'talent@thehrhub.com.ng'];
/** Synthetic values only. */
const PASSWORD = 'not-a-real-password-1';

/** Response contracts: parsing every body also checks the documented shape. */
const errorBody = z.object({ message: z.string(), code: z.string() });
const inbox = z.strictObject({
  id: z.string(),
  address: z.string(),
  host: z.string(),
  port: z.number(),
  senders: z.array(z.string()),
  enabled: z.boolean(),
  checkReplies: z.boolean(),
  checkUnnamed: z.boolean(),
  passwordSet: z.literal(true),
  lastCheckedAt: z.string().nullable(),
  lastError: z.string().nullable(),
  repliesCheckedAt: z.string().nullable(),
  repliesError: z.string().nullable(),
  instructions: z.string().nullable(),
  sendPolicy: z.enum(['draft', 'send']).nullable(),
  effectiveSendPolicy: z.enum(['draft', 'send']),
  jobCount: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
const inboxBody = z.object({ data: inbox });
const inboxList = z.object({ data: z.object({ items: z.array(inbox), defaultSenders: z.array(z.string()) }) });

let db: TestDb;
let app: Express;
let accounts: EmailAccountService;
/** Inboxes the service asked to be checked soon (the IMAP check itself is not run here). */
let checkRequests: string[];

beforeEach(() => {
  db = createTestDb();
  checkRequests = [];
  accounts = new EmailAccountService(db.prisma, {
    encryptionKey: KEY,
    defaultSenders: DEFAULT_SENDERS,
    onChange: (id) => {
      checkRequests.push(id);
    },
  });
  const events = new GatewayEvents();
  app = createApp({
    prisma: db.prisma,
    whatsapp: { status: () => 'open', logout: () => Promise.resolve() },
    optionalSources: { emailAlerts: new EmailAlertService(db.prisma, new JobQueryService(db.prisma, events), KEY, silentLogger) },
    apiKey: OWNER_KEY,
    agentApiKey: AGENT_KEY,
    logger: silentLogger,
    mediaDir: join(tmpdir(), 'wag-email-media-unused'),
    events,
    emailAccounts: accounts,
  });
});

afterEach(async () => {
  await db.cleanup();
});

/** Adds an inbox; example.com is not a known provider, so a test server is given unless the test sets one. */
function addInbox(body: Record<string, unknown>) {
  return request(app).post('/api/email-accounts').set(OWNER).send({ host: 'imap.example.com', ...body });
}

function addInboxAsSent(body: Record<string, unknown>) {
  return request(app).post('/api/email-accounts').set(OWNER).send(body);
}

describe('POST /api/email-accounts', () => {
  it('adds an inbox with the default senders, encrypts the password and never returns it', async () => {
    const res = await addInbox({ address: '  Tolu.Jobs@Example.com ', password: PASSWORD });

    expect(res.status).toBe(201);
    const { data } = inboxBody.parse(res.body);
    expect(data).toMatchObject({ address: 'tolu.jobs@example.com', host: 'imap.example.com', port: 993, senders: DEFAULT_SENDERS, enabled: true, passwordSet: true });
    expect(JSON.stringify(res.body)).not.toContain(PASSWORD);
    const row = await db.prisma.emailAccount.findUniqueOrThrow({ where: { id: data.id } });
    expect(row.password).not.toContain(PASSWORD);
    expect(decrypt(row.password, KEY)).toBe(PASSWORD);
    expect(checkRequests).toEqual([data.id]);
  });

  it.each([
    ['Tolu@Gmail.com', 'imap.gmail.com'],
    ['tolu@googlemail.com', 'imap.gmail.com'],
    ['tolu@yahoo.com', 'imap.mail.yahoo.com'],
    ['tolu@ymail.com', 'imap.mail.yahoo.com'],
  ])('works out the mail server for %s when none is given', async (address, host) => {
    const res = await addInboxAsSent({ address, password: PASSWORD });

    expect(res.status).toBe(201);
    expect(inboxBody.parse(res.body).data).toMatchObject({ host, port: 993 });
  });

  it('asks for the mail server when the address is not a known provider, and adds nothing', async () => {
    const res = await addInboxAsSent({ address: 'tolu@company.example', password: PASSWORD });

    expect(res.status).toBe(400);
    expect(errorBody.parse(res.body)).toEqual({
      code: 'VALIDATION_ERROR',
      message: 'Enter the mail server (IMAP) for this address. Your email provider lists it; the port is usually 993.',
    });
    expect(await db.prisma.emailAccount.count()).toBe(0);
  });

  it('uses a server that is given over the known one, with port 993 when no port is given', async () => {
    const res = await addInboxAsSent({ address: 'tolu@gmail.com', password: PASSWORD, host: 'imap.workspace.example' });

    expect(inboxBody.parse(res.body).data).toMatchObject({ host: 'imap.workspace.example', port: 993 });
  });

  it('keeps its own senders, server and off switch, and does not ask for a check while off', async () => {
    const res = await addInbox({
      address: 'second@example.com',
      password: PASSWORD,
      host: 'IMAP.Example.com',
      port: 1993,
      senders: ['Alerts@Jobs.example', 'alerts@jobs.example', 'news@board.example'],
      enabled: false,
    });

    expect(res.status).toBe(201);
    expect(inboxBody.parse(res.body).data).toMatchObject({ host: 'imap.example.com', port: 1993, senders: ['alerts@jobs.example', 'news@board.example'], enabled: false });
    expect(checkRequests).toEqual([]);
  });

  it.each([
    ['plain spaces', 'abcd efgh ijkl mnop'],
    ['non-breaking spaces', 'abcd\u00a0efgh\u00a0ijkl\u00a0mnop'],
    ['doubled spaces and a line break', '  abcd  efgh\nijkl mnop \n'],
  ])('stores a Google app password pasted with %s without the spaces', async (_case, password) => {
    const res = await addInbox({ address: 'gmail@example.com', password });

    const row = await db.prisma.emailAccount.findUniqueOrThrow({ where: { id: inboxBody.parse(res.body).data.id } });
    expect(decrypt(row.password, KEY)).toBe('abcdefghijklmnop');
  });

  it('keeps the spaces in a password that is not a Google app password', async () => {
    const res = await addInbox({ address: 'other@example.com', password: 'my own pass word' });

    const row = await db.prisma.emailAccount.findUniqueOrThrow({ where: { id: inboxBody.parse(res.body).data.id } });
    expect(decrypt(row.password, KEY)).toBe('my own pass word');
  });

  it('refuses the same inbox twice, whatever the capitals', async () => {
    await addInbox({ address: 'tolu@example.com', password: PASSWORD });
    const res = await addInbox({ address: 'TOLU@example.com', password: PASSWORD });

    expect(res.status).toBe(409);
    expect(errorBody.parse(res.body)).toEqual({ code: 'CONFLICT', message: 'That inbox is already on the list.' });
  });

  it.each([
    ['a missing password', { address: 'a@example.com' }],
    ['an empty password', { address: 'a@example.com', password: '' }],
    ['an address that is not one', { address: 'not-an-address', password: PASSWORD }],
    ['no senders', { address: 'a@example.com', password: PASSWORD, senders: [] }],
    ['a sender that is not an address', { address: 'a@example.com', password: PASSWORD, senders: ['linkedin'] }],
    ['a server name with a path', { address: 'a@example.com', password: PASSWORD, host: 'imap.example.com/x' }],
    ['a port out of range', { address: 'a@example.com', password: PASSWORD, port: 70_000 }],
    ['an unknown field', { address: 'a@example.com', password: PASSWORD, lastUid: 5 }],
  ])('rejects %s with 400 and never echoes the password', async (_case, body) => {
    const res = await addInbox(body);

    expect(res.status).toBe(400);
    expect(errorBody.parse(res.body).code).toBe('VALIDATION_ERROR');
    expect(JSON.stringify(res.body)).not.toContain(PASSWORD);
    expect(await db.prisma.emailAccount.count()).toBe(0);
  });

  it(`stops at ${String(MAX_EMAIL_ACCOUNTS)} inboxes`, async () => {
    await db.prisma.emailAccount.createMany({
      data: Array.from({ length: MAX_EMAIL_ACCOUNTS }, (_, index) => ({ address: `box${String(index)}@example.com`, password: encrypt(PASSWORD, KEY), senders: 'a@b.example' })),
    });

    const res = await addInbox({ address: 'one-more@example.com', password: PASSWORD });

    expect(res.status).toBe(409);
    expect(errorBody.parse(res.body).code).toBe('CONFLICT');
  });
});

describe('the agent key', () => {
  it('cannot list, read, add, change or remove inboxes', async () => {
    const id = inboxBody.parse((await addInbox({ address: 'tolu@example.com', password: PASSWORD })).body).data.id;

    const responses = await Promise.all([
      request(app).get('/api/email-accounts').set(AGENT),
      request(app).get(`/api/email-accounts/${id}`).set(AGENT),
      request(app).post('/api/email-accounts').set(AGENT).send({ address: 'agent@example.com', password: PASSWORD }),
      request(app).patch(`/api/email-accounts/${id}`).set(AGENT).send({ enabled: false }),
      request(app).delete(`/api/email-accounts/${id}`).set(AGENT),
    ]);

    for (const res of responses) {
      expect(res.status).toBe(403);
      expect(errorBody.parse(res.body).code).toBe('FORBIDDEN');
    }
    expect(await db.prisma.emailAccount.count()).toBe(1);
    expect((await db.prisma.emailAccount.findUniqueOrThrow({ where: { id } })).enabled).toBe(true);
  });

  it('sees only counts in the health check, never an address', async () => {
    await addInbox({ address: 'tolu@example.com', password: PASSWORD });
    await addInbox({ address: 'off@example.com', password: PASSWORD, enabled: false });

    const res = await request(app).get('/api/health').set(AGENT);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ data: { emailAlerts: { enabled: true, inboxes: 1, failing: 0, lastCheckedAt: null, lastError: null } } });
    expect(JSON.stringify(res.body)).not.toContain('example.com');
  });
});

describe('GET /api/email-accounts', () => {
  it('lists inboxes in the order they were added, with an empty list first, and the default senders', async () => {
    expect(inboxList.parse((await request(app).get('/api/email-accounts').set(OWNER)).body).data).toMatchObject({ items: [], defaultSenders: DEFAULT_SENDERS });
    await addInbox({ address: 'first@example.com', password: PASSWORD });
    await addInbox({ address: 'second@example.com', password: PASSWORD });

    const res = await request(app).get('/api/email-accounts').set(OWNER);

    expect(res.status).toBe(200);
    expect(inboxList.parse(res.body).data.items.map((item) => item.address)).toEqual(['first@example.com', 'second@example.com']);
    expect(JSON.stringify(res.body)).not.toContain(PASSWORD);
  });

  it('answers 404 for an inbox that does not exist', async () => {
    const res = await request(app).get('/api/email-accounts/missing').set(OWNER);

    expect(res.status).toBe(404);
    expect(errorBody.parse(res.body)).toEqual({ code: 'NOT_FOUND', message: 'Inbox not found.' });
  });
});

describe('PATCH /api/email-accounts/:id', () => {
  async function storedInbox() {
    const id = inboxBody.parse((await addInbox({ address: 'tolu@example.com', password: PASSWORD })).body).data.id;
    checkRequests = [];
    return id;
  }

  it('changes the senders without asking for a check', async () => {
    const id = await storedInbox();

    const res = await request(app).patch(`/api/email-accounts/${id}`).set(OWNER).send({ senders: ['alerts@jobs.example'] });

    expect(res.status).toBe(200);
    expect(inboxBody.parse(res.body).data.senders).toEqual(['alerts@jobs.example']);
    expect(checkRequests).toEqual([]);
  });

  it('keeps the failure and asks for no check when the same server comes back with new senders (as the dashboard sends it)', async () => {
    const id = await storedInbox();
    await db.prisma.emailAccount.update({ where: { id }, data: { lastError: 'Invalid credentials (Failure)' } });

    const res = await request(app)
      .patch(`/api/email-accounts/${id}`)
      .set(OWNER)
      .send({ senders: ['alerts@jobs.example'], host: 'imap.example.com', port: 993 });

    expect(res.status).toBe(200);
    expect(inboxBody.parse(res.body).data.lastError).toBe('Invalid credentials (Failure)');
    expect(checkRequests).toEqual([]);
  });

  it('takes a new password, clears the old failure and asks for a check', async () => {
    const id = await storedInbox();
    await db.prisma.emailAccount.update({ where: { id }, data: { lastError: 'Invalid credentials (Failure)' } });

    const res = await request(app).patch(`/api/email-accounts/${id}`).set(OWNER).send({ password: 'a-new-password-2' });

    expect(res.status).toBe(200);
    expect(inboxBody.parse(res.body).data.lastError).toBeNull();
    expect(decrypt((await db.prisma.emailAccount.findUniqueOrThrow({ where: { id } })).password, KEY)).toBe('a-new-password-2');
    expect(checkRequests).toEqual([id]);
  });

  it('switches an inbox off, and asks for a check only when it is switched back on', async () => {
    const id = await storedInbox();

    const off = await request(app).patch(`/api/email-accounts/${id}`).set(OWNER).send({ enabled: false });
    expect(inboxBody.parse(off.body).data.enabled).toBe(false);
    expect(checkRequests).toEqual([]);

    const on = await request(app).patch(`/api/email-accounts/${id}`).set(OWNER).send({ enabled: true });
    expect(inboxBody.parse(on.body).data.enabled).toBe(true);
    expect(checkRequests).toEqual([id]);
  });

  it('refuses an empty change, a new address and a missing inbox', async () => {
    const id = await storedInbox();

    const empty = await request(app).patch(`/api/email-accounts/${id}`).set(OWNER).send({});
    const address = await request(app).patch(`/api/email-accounts/${id}`).set(OWNER).send({ address: 'other@example.com' });
    const missing = await request(app).patch('/api/email-accounts/missing').set(OWNER).send({ enabled: false });

    expect(empty.status).toBe(400);
    expect(address.status).toBe(400);
    expect(missing.status).toBe(404);
    expect(errorBody.parse(missing.body).code).toBe('NOT_FOUND');
  });
});

describe('DELETE /api/email-accounts/:id', () => {
  it('removes the inbox, then answers 404 for it', async () => {
    const id = inboxBody.parse((await addInbox({ address: 'tolu@example.com', password: PASSWORD })).body).data.id;

    const res = await request(app).delete(`/api/email-accounts/${id}`).set(OWNER);
    const again = await request(app).delete(`/api/email-accounts/${id}`).set(OWNER);

    expect(res.status).toBe(204);
    expect(again.status).toBe(404);
    expect(await db.prisma.emailAccount.count()).toBe(0);
  });
});

describe('EmailAccountService.importFromEnv', () => {
  const ENV_INBOX = { host: 'imap.gmail.com', port: 993, user: 'Tolu@Example.com', password: PASSWORD, senders: ['Jobalerts-noreply@linkedin.com'] };

  it('copies the .env inbox once with the read position it had, and drops the old record', async () => {
    await db.prisma.authState.create({ data: { id: 'email:lastUid', value: encrypt('4321', KEY) } });

    expect(await accounts.importFromEnv(ENV_INBOX, silentLogger)).toBe(true);

    const row = await db.prisma.emailAccount.findUniqueOrThrow({ where: { address: 'tolu@example.com' } });
    expect(row).toMatchObject({ lastUid: 4321, senders: 'jobalerts-noreply@linkedin.com', enabled: true });
    expect(decrypt(row.password, KEY)).toBe(PASSWORD);
    expect(await db.prisma.authState.findUnique({ where: { id: 'email:lastUid' } })).toBeNull();
  });

  it('does not overwrite an inbox already in the list, so dashboard changes win', async () => {
    await accounts.importFromEnv(ENV_INBOX, silentLogger);
    await db.prisma.emailAccount.update({ where: { address: 'tolu@example.com' }, data: { senders: 'talent@thehrhub.com.ng', enabled: false } });

    expect(await accounts.importFromEnv({ ...ENV_INBOX, password: 'changed-in-env' }, silentLogger)).toBe(false);

    const row = await db.prisma.emailAccount.findUniqueOrThrow({ where: { address: 'tolu@example.com' } });
    expect(row).toMatchObject({ senders: 'talent@thehrhub.com.ng', enabled: false });
    expect(decrypt(row.password, KEY)).toBe(PASSWORD);
  });

  it('starts with the 14-day look-back when there was no read position, and does nothing without a password', async () => {
    expect(await accounts.importFromEnv({ ...ENV_INBOX, password: '' }, silentLogger)).toBe(false);
    expect(await accounts.importFromEnv(ENV_INBOX, silentLogger)).toBe(true);

    expect((await db.prisma.emailAccount.findUniqueOrThrow({ where: { address: 'tolu@example.com' } })).lastUid).toBeNull();
  });
});

describe('EmailAlertService.checkAll', () => {
  it('records a failure on the failing inbox only, skips switched-off inboxes, and reports it in the health check', async () => {
    // A password saved under another key cannot be read: the check fails before any network call.
    await db.prisma.emailAccount.createMany({
      data: [
        { address: 'broken@example.com', password: encrypt(PASSWORD, Buffer.alloc(32, 9)), senders: 'a@b.example' },
        { address: 'off@example.com', password: 'not-even-encrypted', senders: 'a@b.example', enabled: false },
      ],
    });
    const alerts = new EmailAlertService(db.prisma, new JobQueryService(db.prisma, new GatewayEvents()), KEY, silentLogger);

    await expect(alerts.checkAll()).resolves.toEqual({ emails: 0, listed: 0, created: 0 });

    const broken = await db.prisma.emailAccount.findUniqueOrThrow({ where: { address: 'broken@example.com' } });
    const off = await db.prisma.emailAccount.findUniqueOrThrow({ where: { address: 'off@example.com' } });
    expect(broken.lastError).toBe('The saved app password cannot be read. Enter it again.');
    expect(broken.lastCheckedAt).toBeNull();
    expect(off.lastError).toBeNull();
    await expect(alerts.status()).resolves.toEqual({ lastCheckedAt: null, lastError: broken.lastError, inboxes: 1, failing: 1 });
  });
});
