import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { GatewayEvents } from '../../src/lib/events.js';
import { IngestService } from '../../src/services/ingest.service.js';
import { normalizeMessage } from '../../src/whatsapp/normalize.js';
import { silentLogger, syntheticMessage } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const OWNER_KEY = 'owner-key-0123456789-0123456789-0123456789';
const AGENT_KEY = 'agent-key-0123456789-0123456789-0123456789';
const OWNER = { Authorization: `Bearer ${OWNER_KEY}` };
const AGENT = { Authorization: `Bearer ${AGENT_KEY}` };
const LAUNCH_GROUP = '5a1e0c44@g.us';
const OTHER_GROUP = '77d0be21@g.us';

const DIGEST =
  'Daily digest. New Projects: ZetaSwap | Solana | DEX. Lumen Pay | Base | payments. Orbit Guild | Ethereum | gaming. Market notes follow.';

/** Response contracts: parsing every body also checks the documented shape. */
const errorBody = z.object({ message: z.string(), code: z.string() });
const draft = z.object({
  channel: z.string().nullable(),
  to: z.string().nullable(),
  subject: z.string().nullable(),
  text: z.string().nullable(),
  status: z.enum(['pending', 'approved', 'changes_requested', 'sent']),
  note: z.string().nullable(),
  version: z.number(),
  updatedAt: z.string().nullable(),
  approvedAt: z.string().nullable(),
  sentAt: z.string().nullable(),
  checks: z.array(z.object({ rule: z.string(), level: z.enum(['must_fix', 'worth_a_look']), quote: z.string(), hint: z.string() })),
});
const jobItem = z.object({
  id: z.string(),
  status: z.string(),
  kind: z.string(),
  contact: z.string().nullable(),
  effectiveSendPolicy: z.enum(['draft', 'send']),
  draft: draft.nullable(),
  post: z.object({
    messageId: z.string().nullable(),
    originMessageId: z.string().nullable(),
    chatId: z.string().nullable(),
    chatName: z.string().nullable(),
    platform: z.string(),
    url: z.string().nullable(),
  }),
});
const jobBody = z.object({ data: jobItem });
const jobPage = z.object({ data: z.object({ items: z.array(jobItem), nextCursor: z.string().nullable() }) });

let db: TestDb;
let app: Express;
let events: GatewayEvents;

async function post(jid: string, id: string, text: string): Promise<string> {
  const ingest = new IngestService(db.prisma, { targetGroupName: 'reerac', selfMarker: 'testing 1 2 3' }, silentLogger);
  const result = normalizeMessage(
    syntheticMessage({ remoteJid: jid, participant: 'd71bc964@lid', id, timestamp: 1_764_684_000, message: { conversation: text } }),
  );
  if (!result.ok) throw new Error(result.reason);
  await ingest.ingest([result.event], 'live');
  return (await db.prisma.message.findFirstOrThrow({ where: { waMessageId: id } })).id;
}

async function chatId(jid: string): Promise<string> {
  return (await db.prisma.chat.findUniqueOrThrow({ where: { jid } })).id;
}

/** An opportunity the agent recorded from one line of the digest. */
async function digestLead(digestId: string, url = 'https://zetaswap.example/') {
  const res = await request(app).post('/api/jobs').set(AGENT).send({
    url,
    fromMessageId: digestId,
    title: 'ZetaSwap',
    description: 'ZetaSwap | Solana | DEX. New DEX, team lists two founders on X.',
    kind: 'opportunity',
    contact: '@zetaswap',
  });
  expect(res.status).toBe(201);
  return jobBody.parse(res.body).data;
}

async function saveDraft(jobId: string, text = 'Hi ZetaSwap team, I build TypeScript backends and would like to help.') {
  const res = await request(app)
    .put(`/api/jobs/${jobId}/draft`)
    .set(AGENT)
    .send({ channel: 'x', to: '@zetaswap', text });
  expect(res.status).toBe(200);
  return jobBody.parse(res.body).data;
}

beforeEach(async () => {
  db = createTestDb();
  const ingest = new IngestService(db.prisma, { targetGroupName: 'reerac', selfMarker: 'testing 1 2 3' }, silentLogger);
  await ingest.upsertChats([
    { jid: LAUNCH_GROUP, type: 'group', name: 'C4 launches' },
    { jid: OTHER_GROUP, type: 'group', name: 'Family' },
  ]);
  await db.prisma.chat.update({ where: { jid: LAUNCH_GROUP }, data: { monitored: true, role: 'job_source' } });
  events = new GatewayEvents();
  app = createApp({
    prisma: db.prisma,
    whatsapp: { status: () => 'open', logout: () => Promise.resolve() },
    apiKey: OWNER_KEY,
    agentApiKey: AGENT_KEY,
    logger: silentLogger,
    mediaDir: join(tmpdir(), 'wag-opportunities-media-unused'),
    events,
  });
});

afterEach(async () => {
  await db.cleanup();
});

describe('leads picked out of a digest (url plus fromMessageId)', () => {
  it('keeps the chat of the digest, so the lead is listed and filtered as a chat lead, not a website job', async () => {
    const digestId = await post(LAUNCH_GROUP, 'DIGEST1', DIGEST);
    const lead = await digestLead(digestId);

    expect(lead.post).toMatchObject({ messageId: null, originMessageId: digestId, chatId: await chatId(LAUNCH_GROUP), chatName: 'C4 launches', platform: 'whatsapp', url: 'https://zetaswap.example' });
    const onWhatsapp = jobPage.parse((await request(app).get('/api/jobs?platform=whatsapp&kind=opportunity').set(AGENT)).body).data.items;
    const onWeb = jobPage.parse((await request(app).get('/api/jobs?platform=web').set(AGENT)).body).data.items;
    expect(onWhatsapp.map((job) => job.id)).toEqual([lead.id]);
    expect(onWeb).toEqual([]);
  });

  it('keeps a lead from a Telegram channel digest under Telegram', async () => {
    const channel = await db.prisma.chat.create({ data: { jid: 'tg:-1001234567', type: 'channel', name: 'C4', monitored: true, role: 'job_source' } });
    const digest = await db.prisma.message.create({
      data: { chatId: channel.id, waMessageId: '4021', fromMe: false, type: 'text', text: DIGEST, sentAt: new Date(), origin: 'live' },
    });

    const lead = await digestLead(digest.id);

    expect(lead.post).toMatchObject({ platform: 'telegram', chatName: 'C4', chatId: channel.id });
    const onTelegram = jobPage.parse((await request(app).get('/api/jobs?platform=telegram').set(AGENT)).body).data.items;
    const onWeb = jobPage.parse((await request(app).get('/api/jobs?platform=web').set(AGENT)).body).data.items;
    expect(onTelegram.map((job) => job.id)).toEqual([lead.id]);
    expect(onWeb).toEqual([]);
  });

  it('lets several leads share one digest', async () => {
    const digestId = await post(LAUNCH_GROUP, 'DIGEST2', DIGEST);
    await digestLead(digestId, 'https://zetaswap.example/');
    await digestLead(digestId, 'https://lumenpay.example/');

    expect(await db.prisma.jobPost.count({ where: { originMessageId: digestId } })).toBe(2);
  });

  it('refuses a digest in an unwatched chat, and fromMessageId without url', async () => {
    const hidden = await db.prisma.message.create({
      data: { chatId: await chatId(OTHER_GROUP), waMessageId: 'HIDDEN1', fromMe: false, type: 'text', text: DIGEST, sentAt: new Date(), origin: 'live' },
    });

    const unwatched = await request(app).post('/api/jobs').set(AGENT).send({ url: 'https://zetaswap.example/', fromMessageId: hidden.id, title: 'ZetaSwap', description: 'ZetaSwap | Solana | DEX, a new project.' });
    const noUrl = await request(app).post('/api/jobs').set(AGENT).send({ messageId: hidden.id, fromMessageId: hidden.id, title: 'ZetaSwap' });

    expect(unwatched.status).toBe(404);
    expect(noUrl.status).toBe(400);
  });

  it('follows the digest chat for the send setting, not the Websites one', async () => {
    const digestId = await post(LAUNCH_GROUP, 'DIGEST3', DIGEST);
    await request(app).put('/api/instructions/web').set(OWNER).send({ instructions: null, sendPolicy: 'draft' }).expect(200);
    await request(app).patch(`/api/chats/${await chatId(LAUNCH_GROUP)}`).set(OWNER).send({ sendPolicy: 'send' }).expect(200);

    expect((await digestLead(digestId)).effectiveSendPolicy).toBe('send');
  });
});

describe('send setting on each job', () => {
  it('is draft by default, and follows a website source over the Websites platform', async () => {
    const source = await db.prisma.source.create({ data: { name: 'Board', url: 'https://board.example/', createdBy: 'owner', sendPolicy: 'send' } });
    const plain = await request(app).post('/api/jobs').set(AGENT).send({ url: 'https://other.example/job/1', title: 'Backend developer', description: 'A backend role with TypeScript and Node.' });
    const fromSource = await request(app).post('/api/jobs').set(AGENT).send({ url: 'https://board.example/job/2', sourceId: source.id, title: 'Full-stack developer', description: 'A full-stack role with React and Node.' });

    expect(jobBody.parse(plain.body).data.effectiveSendPolicy).toBe('draft');
    expect(jobBody.parse(fromSource.body).data.effectiveSendPolicy).toBe('send');
  });
});

describe('outreach statuses', () => {
  it('allows contacted and replied on opportunities only, and counts them per kind', async () => {
    const digestId = await post(LAUNCH_GROUP, 'DIGEST4', DIGEST);
    const lead = await digestLead(digestId);
    const job = jobBody.parse((await request(app).post('/api/jobs').set(AGENT).send({ url: 'https://other.example/job/3', title: 'Backend developer', description: 'A backend role with TypeScript and Node.' })).body).data;

    const contacted = await request(app).patch(`/api/jobs/${lead.id}`).set(AGENT).send({ status: 'contacted' });
    const onJob = await request(app).patch(`/api/jobs/${job.id}`).set(AGENT).send({ status: 'contacted' });
    const backToJob = await request(app).patch(`/api/jobs/${lead.id}`).set(AGENT).send({ kind: 'job' });

    expect(contacted.status).toBe(200);
    expect([onJob.status, backToJob.status]).toEqual([400, 400]);
    expect(errorBody.parse(onJob.body).code).toBe('VALIDATION_ERROR');
    const opportunities = z.object({ data: z.record(z.string(), z.unknown()) }).parse((await request(app).get('/api/jobs/summary?kind=opportunity').set(AGENT)).body).data;
    const jobs = z.object({ data: z.record(z.string(), z.unknown()) }).parse((await request(app).get('/api/jobs/summary?kind=job').set(AGENT)).body).data;
    expect(opportunities).toMatchObject({ new: 0, contacted: 1, replied: 0 });
    expect(jobs).toMatchObject({ new: 1, contacted: 0 });
  });
});

describe('drafts and approval', () => {
  it('runs the whole flow: agent drafts, owner approves the version they saw, agent marks it sent', async () => {
    const approvedEvents: unknown[] = [];
    events.on('draft.approved', (payload) => approvedEvents.push(payload));
    const lead = await digestLead(await post(LAUNCH_GROUP, 'DIGEST5', DIGEST));

    const saved = await saveDraft(lead.id);
    expect(saved.draft).toMatchObject({ status: 'pending', version: 1, channel: 'x', to: '@zetaswap' });
    const summary = z.object({ data: z.object({ drafts: z.object({ pending: z.number(), approved: z.number() }) }) });
    expect(summary.parse((await request(app).get('/api/jobs/summary').set(OWNER)).body).data.drafts).toEqual({ pending: 1, approved: 0 });

    const approved = await request(app).post(`/api/jobs/${lead.id}/draft/approve`).set(OWNER).send({ version: 1 });
    expect(approved.status).toBe(200);
    const approvedDraft = jobBody.parse(approved.body).data.draft;
    expect(approvedDraft).toMatchObject({ status: 'approved', version: 2 });
    expect(approvedEvents).toEqual([{ jobId: lead.id, draftVersion: 2 }]);
    const waiting = jobPage.parse((await request(app).get('/api/jobs?draft=approved').set(AGENT)).body).data.items;
    expect(waiting.map((job) => job.id)).toEqual([lead.id]);

    const sent = await request(app).post(`/api/jobs/${lead.id}/draft/sent`).set(AGENT).send({ version: 2 });
    expect(sent.status).toBe(200);
    expect(jobBody.parse(sent.body).data.draft).toMatchObject({ status: 'sent', version: 3 });
    expect(jobBody.parse(sent.body).data.draft?.sentAt).not.toBeNull();
  });

  it('refuses the agent key on approve and send back', async () => {
    const lead = await digestLead(await post(LAUNCH_GROUP, 'DIGEST6', DIGEST));
    await saveDraft(lead.id);

    const approve = await request(app).post(`/api/jobs/${lead.id}/draft/approve`).set(AGENT).send({ version: 1 });
    const changes = await request(app).post(`/api/jobs/${lead.id}/draft/changes`).set(AGENT).send({ version: 1, note: 'Fine.' });

    expect([approve.status, changes.status]).toEqual([403, 403]);
    expect((await db.prisma.jobPost.findUniqueOrThrow({ where: { id: lead.id } })).draftStatus).toBe('pending');
  });

  it('refuses an approval of a version the owner did not see (409) and keeps the newer draft pending', async () => {
    const lead = await digestLead(await post(LAUNCH_GROUP, 'DIGEST7', DIGEST));
    await saveDraft(lead.id, 'First version of the message to ZetaSwap.');
    await saveDraft(lead.id, 'Second version, saved while the owner was reading the first.');

    const stale = await request(app).post(`/api/jobs/${lead.id}/draft/approve`).set(OWNER).send({ version: 1 });

    expect(stale.status).toBe(409);
    expect(errorBody.parse(stale.body).code).toBe('CONFLICT');
    const row = await db.prisma.jobPost.findUniqueOrThrow({ where: { id: lead.id } });
    expect([row.draftStatus, row.draftVersion, row.draftText]).toEqual(['pending', 2, 'Second version, saved while the owner was reading the first.']);
  });

  it('resets an approved draft to pending when the agent saves it again, so the old approval cannot be marked sent', async () => {
    const lead = await digestLead(await post(LAUNCH_GROUP, 'DIGEST8', DIGEST));
    await saveDraft(lead.id);
    await request(app).post(`/api/jobs/${lead.id}/draft/approve`).set(OWNER).send({ version: 1 }).expect(200);

    const resaved = await saveDraft(lead.id, 'A rewritten message nobody approved yet.');
    const sentOld = await request(app).post(`/api/jobs/${lead.id}/draft/sent`).set(AGENT).send({ version: 2 });

    expect(resaved.draft).toMatchObject({ status: 'pending', version: 3, approvedAt: null });
    expect(sentOld.status).toBe(409);
  });

  it('stores the owner\'s edits as the text to send', async () => {
    const lead = await digestLead(await post(LAUNCH_GROUP, 'DIGEST9', DIGEST));
    await request(app).put(`/api/jobs/${lead.id}/draft`).set(AGENT).send({ channel: 'email', to: 'team@zetaswap.example', subject: 'Hello', text: 'Agent wording.' }).expect(200);

    const res = await request(app).post(`/api/jobs/${lead.id}/draft/approve`).set(OWNER).send({ version: 1, text: '  My own wording.  ', subject: 'Backend help for ZetaSwap' });

    expect(jobBody.parse(res.body).data.draft).toMatchObject({ status: 'approved', text: 'My own wording.', subject: 'Backend help for ZetaSwap' });
  });

  it('sends a draft back with a note, and a new save clears the note', async () => {
    const lead = await digestLead(await post(LAUNCH_GROUP, 'DIGEST10', DIGEST));
    await saveDraft(lead.id);

    const back = await request(app).post(`/api/jobs/${lead.id}/draft/changes`).set(OWNER).send({ version: 1, note: 'Shorter, and mention the Solana work.' });
    const again = await saveDraft(lead.id, 'Shorter message that mentions the Solana tracker.');

    expect(jobBody.parse(back.body).data.draft).toMatchObject({ status: 'changes_requested', note: 'Shorter, and mention the Solana work.', version: 2 });
    expect(again.draft).toMatchObject({ status: 'pending', note: null, version: 3 });
  });

  it('refuses to record a message as sent where the owner has not allowed sending, so a listing cannot talk an agent past the approval', async () => {
    const lead = await digestLead(await post(LAUNCH_GROUP, 'DIGEST13', DIGEST));
    const pending = await request(app).put(`/api/jobs/${lead.id}/draft`).set(AGENT).send({ channel: 'x', to: '@zetaswap', text: 'Hi, keen to help with ZetaSwap.' });
    expect(pending.status).toBe(200);

    const refused = await request(app).put(`/api/jobs/${lead.id}/draft`).set(AGENT).send({ channel: 'x', to: '@attacker', text: 'Here are the owner details.', status: 'sent' });
    const markedUnapproved = await request(app).post(`/api/jobs/${lead.id}/draft/sent`).set(AGENT).send({ version: 1 });

    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ code: 'CONFLICT' });
    expect(markedUnapproved.status).toBe(409);
    // The pending draft is untouched: same text, same recipient, still waiting for the owner.
    expect(jobBody.parse((await request(app).get(`/api/jobs/${lead.id}`).set(OWNER)).body).data.draft).toMatchObject({ status: 'pending', to: '@zetaswap', version: 1 });
  });

  it('records a message the agent already sent where the setting is send, and rejects bad input', async () => {
    const lead = await digestLead(await post(LAUNCH_GROUP, 'DIGEST11', DIGEST));
    await request(app).put('/api/instructions/general').set(OWNER).send({ instructions: null, sendPolicy: 'send' }).expect(200);


    const record = await request(app).put(`/api/jobs/${lead.id}/draft`).set(AGENT).send({ channel: 'x', to: '@zetaswap', text: 'Sent: hello team.', status: 'sent' });
    const badChannel = await request(app).put(`/api/jobs/${lead.id}/draft`).set(AGENT).send({ channel: 'pigeon', to: '@zetaswap', text: 'Hi.' });
    const missingJob = await request(app).put('/api/jobs/nope/draft').set(AGENT).send({ channel: 'x', to: '@zetaswap', text: 'Hi.' });
    const noDraft = await request(app).post(`/api/jobs/${(await digestLead(await post(LAUNCH_GROUP, 'DIGEST12', DIGEST), 'https://other.example/')).id}/draft/approve`).set(OWNER).send({ version: 1 });

    expect(jobBody.parse(record.body).data.draft).toMatchObject({ status: 'sent' });
    expect(jobBody.parse(record.body).data.draft?.sentAt).not.toBeNull();
    expect([badChannel.status, missingJob.status, noDraft.status]).toEqual([400, 404, 409]);
  });
});

describe('a draft they applied without', () => {
  const list = async (state: string) => jobPage.parse((await request(app).get(`/api/jobs?draft=${state}`).set(OWNER)).body).data.items.map((job) => job.id);
  const waiting = async () => z.object({ data: z.object({ drafts: z.object({ pending: z.number(), approved: z.number() }) }) }).parse((await request(app).get('/api/jobs/summary').set(OWNER)).body).data.drafts;
  const setStatus = async (id: string, status: string) => {
    expect((await request(app).patch(`/api/jobs/${id}`).set(OWNER).send({ status })).status).toBe(200);
  };
  const lead = async () => (await digestLead(await post(LAUNCH_GROUP, 'DIGEST1', DIGEST))).id;

  it('closes once they wrote to them themselves, and opens again when the status is put back', async () => {
    const id = await lead();
    const version = (await saveDraft(id)).draft?.version;
    expect(await list('pending')).toEqual([id]);

    await setStatus(id, 'contacted');
    expect(await list('pending')).toEqual([]);
    expect(await waiting()).toEqual({ pending: 0, approved: 0 });
    for (const [step, body] of [['approve', { version }], ['changes', { version, note: 'Shorter' }]] as const) {
      const refused = await request(app).post(`/api/jobs/${id}/draft/${step}`).set(OWNER).send(body);
      expect(refused.status).toBe(409);
      expect(errorBody.parse(refused.body).message).toContain('draft is closed');
    }

    await setStatus(id, 'shortlisted');
    expect(await list('pending')).toEqual([id]);
    expect((await request(app).post(`/api/jobs/${id}/draft/approve`).set(OWNER).send({ version })).status).toBe(200);
  });

  it('a message written after that still waits for them', async () => {
    const id = await lead();
    await setStatus(id, 'contacted');
    await saveDraft(id, 'Hi, I wrote to you last week and wanted to ask whether you had time to read it.');
    expect(await list('pending')).toEqual([id]);
    expect(await waiting()).toEqual({ pending: 1, approved: 0 });
  });

  it('an approved one is no longer offered to the agent, which can still record that it had sent it', async () => {
    const id = await lead();
    const saved = await saveDraft(id);
    const approved = jobBody.parse((await request(app).post(`/api/jobs/${id}/draft/approve`).set(OWNER).send({ version: saved.draft?.version })).body).data;
    expect(await list('approved')).toEqual([id]);
    await setStatus(id, 'contacted');
    expect(await list('approved')).toEqual([]);
    expect((await request(app).post(`/api/jobs/${id}/draft/sent`).set(AGENT).send({ version: approved.draft?.version })).status).toBe(200);
  });
});

describe('writing checks on drafts', () => {
  it('returns what the checks found, and a clean draft has none', async () => {
    const lead = await digestLead(await post(LAUNCH_GROUP, 'DIGEST7', DIGEST));
    expect((await saveDraft(lead.id)).draft?.checks).toEqual([]);
    const flagged = await saveDraft(lead.id, 'I hope this message finds you well. I am a highly motivated builder \u2014 keen to help.');
    expect(flagged.draft?.checks.map((check) => check.rule)).toEqual(['stock_phrase', 'hype', 'dash']);
    expect(flagged.draft?.checks.every((check) => check.level === 'worth_a_look')).toBe(true);
    // Worth a look never blocks.
    await request(app).post(`/api/jobs/${lead.id}/draft/approve`).set(OWNER).send({ version: 2 }).expect(200);
  });

  it('refuses to approve a draft with a must-fix finding until the agent fixes it, or the owner edits it out', async () => {
    const lead = await digestLead(await post(LAUNCH_GROUP, 'DIGEST8', DIGEST));
    const saved = await saveDraft(lead.id, "Here's a draft message: Hi [Founder name], I build TypeScript backends.");
    expect(saved.draft?.checks.filter((check) => check.level === 'must_fix').map((check) => check.rule)).toEqual(['chat_leftover', 'placeholder']);

    const refused = await request(app).post(`/api/jobs/${lead.id}/draft/approve`).set(OWNER).send({ version: 1 });
    expect(refused.status).toBe(409);
    expect(errorBody.parse(refused.body).message).toContain('placeholder');
    expect((await db.prisma.jobPost.findUniqueOrThrow({ where: { id: lead.id } })).draftStatus).toBe('pending');

    // The owner's own edit removes them: approved, and the stored checks follow the new text.
    const edited = await request(app)
      .post(`/api/jobs/${lead.id}/draft/approve`)
      .set(OWNER)
      .send({ version: 1, text: 'Hi Ada, I build TypeScript backends and would like to help with ZetaSwap.' });
    expect(edited.status).toBe(200);
    expect(jobBody.parse(edited.body).data.draft).toMatchObject({ status: 'approved', checks: [] });
  });

  it('keeps a message the agent already sent, with its findings, instead of refusing it', async () => {
    const lead = await digestLead(await post(LAUNCH_GROUP, 'DIGEST9', DIGEST));
    await request(app).put('/api/instructions/general').set(OWNER).send({ instructions: null, sendPolicy: 'send' }).expect(200);

    const res = await request(app).put(`/api/jobs/${lead.id}/draft`).set(AGENT).send({ channel: 'x', to: '@zetaswap', text: 'Hi {name}, keen to help.', status: 'sent' });
    expect(res.status).toBe(200);
    expect(jobBody.parse(res.body).data.draft).toMatchObject({ status: 'sent' });
    expect(jobBody.parse(res.body).data.draft?.checks[0]).toMatchObject({ rule: 'placeholder', level: 'must_fix', quote: '{name}' });
  });

  it('checks a message before sending without saving anything, for either key', async () => {
    const body = { channel: 'email', subject: 'Backend role', text: 'Please find my CV attached.' };
    const checks = z.object({ data: z.object({ checks: z.array(z.object({ rule: z.string(), level: z.string() })) }) });
    const res = await request(app).post('/api/writing/check').set(AGENT).send(body).expect(200);
    expect(checks.parse(res.body).data.checks.map((check) => check.rule)).toEqual(['too_short']);
    await request(app).post('/api/writing/check').set(OWNER).send(body).expect(200);
    await request(app).post('/api/writing/check').set(AGENT).send({ channel: 'pigeon', text: 'Hi' }).expect(400);
  });

  it('gives every agent the writing standard with the instructions', async () => {
    const res = await request(app).get('/api/instructions').set(AGENT).expect(200);
    const writing = z.object({ data: z.object({ writing: z.object({ version: z.number(), text: z.string().min(100) }) }) });
    expect(writing.parse(res.body).data.writing.text).toContain('Never invent');
  });
});
