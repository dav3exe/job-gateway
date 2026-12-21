import { mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { GatewayEvents } from '../../src/lib/events.js';
import { removeOrphanScreenshots } from '../../src/services/capture.service.js';
import { silentLogger } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const OWNER_KEY = 'owner-key-0123456789-0123456789-0123456789';
const AGENT_KEY = 'agent-key-0123456789-0123456789-0123456789';
const OWNER = { Authorization: `Bearer ${OWNER_KEY}` };
const AGENT = { Authorization: `Bearer ${AGENT_KEY}` };

/** The smallest real PNG: the 8-byte signature and an IHDR chunk are enough for the byte check. */
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489', 'hex');
const FORM_TEXT = 'Applying for the backend engineer role at Kora through their careers form, with my CV and a short note about the payments API I built.';

const capture = z.object({
  id: z.string(),
  stage: z.enum(['before_submit', 'after_submit']),
  pageUrl: z.string(),
  fields: z.array(z.object({ label: z.string(), value: z.string() })),
  hasScreenshot: z.boolean(),
  draftVersion: z.number(),
  updatedAt: z.string(),
});
const jobBody = z.object({
  data: z.object({
    id: z.string(),
    draft: z.object({ status: z.string(), version: z.number(), captures: z.array(capture) }).nullable(),
  }),
});
const errorBody = z.object({ message: z.string(), code: z.string() });

let db: TestDb;
let app: Express;
let dir: string;

const FIELDS = [
  { label: 'Full name', value: 'Tolu David' },
  { label: 'Email', value: 'tolu@example.com' },
  { label: 'CV', value: 'tolu-david-cv.pdf' },
];

async function formJob(): Promise<string> {
  const res = await request(app)
    .post('/api/jobs')
    .set(AGENT)
    .send({ url: 'https://kora.example/careers/backend', title: 'Backend engineer', description: 'Backend engineer at Kora. Apply through the form on our careers page.' });
  expect(res.status).toBe(201);
  return jobBody.parse(res.body).data.id;
}

async function saveFormDraft(id: string, status: 'pending' | 'sent' = 'pending') {
  const res = await request(app).put(`/api/jobs/${id}/draft`).set(AGENT).send({ channel: 'form', to: 'https://kora.example/careers/backend', text: FORM_TEXT, status });
  expect(res.status).toBe(200);
  return jobBody.parse(res.body).data;
}

const attach = (id: string, version: number, stage = 'before_submit', fields = FIELDS) =>
  request(app).put(`/api/jobs/${id}/draft/capture`).set(AGENT).send({ version, stage, pageUrl: 'https://kora.example/careers/backend/apply', fields });

const screenshot = (id: string, version: number, body: Buffer = PNG, stage = 'before_submit', type = 'image/png') =>
  request(app).put(`/api/jobs/${id}/draft/capture/${stage}/screenshot?version=${String(version)}`).set(AGENT).set('Content-Type', type).send(body);

beforeEach(() => {
  db = createTestDb();
  dir = mkdtempSync(join(tmpdir(), 'wag-applications-'));
  app = createApp({
    prisma: db.prisma,
    whatsapp: { status: () => 'open', logout: () => Promise.resolve() },
    apiKey: OWNER_KEY,
    agentApiKey: AGENT_KEY,
    logger: silentLogger,
    mediaDir: join(tmpdir(), 'wag-captures-media-unused'),
    applicationsDir: dir,
    events: new GatewayEvents(),
  });
});

afterEach(async () => {
  await db.cleanup();
  rmSync(dir, { recursive: true, force: true });
});

describe('attaching the filled form', () => {
  it('stores the fields and a screenshot with the draft, and the owner opens the screenshot through a signed link', async () => {
    const id = await formJob();
    const draft = (await saveFormDraft(id)).draft;
    expect(draft?.captures).toEqual([]);

    const attached = await attach(id, 1);
    expect(attached.status).toBe(200);
    expect(jobBody.parse(attached.body).data.draft?.captures[0]).toMatchObject({ stage: 'before_submit', fields: FIELDS, hasScreenshot: false, draftVersion: 1 });

    const shot = await screenshot(id, 1);
    expect(shot.status).toBe(200);
    const stored = jobBody.parse(shot.body).data.draft?.captures[0];
    expect(stored?.hasScreenshot).toBe(true);
    expect(readdirSync(dir)).toHaveLength(1);

    const links = z.object({ data: z.object({ items: z.array(z.object({ url: z.string() })) }) });
    const agentLink = await request(app).post('/api/file-links').set(AGENT).send({ files: [{ kind: 'application-capture', id: stored?.id }] });
    expect(agentLink.status).toBe(403);
    const link = links.parse((await request(app).post('/api/file-links').set(OWNER).send({ files: [{ kind: 'application-capture', id: stored?.id }] }).expect(201)).body).data.items[0];
    const file = await request(app).get(link?.url ?? '').expect(200);
    expect(file.headers['content-type']).toBe('image/png');
    expect(file.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.from(file.body as Buffer).equals(PNG)).toBe(true);
    await request(app).get(`/api/files/application-capture/${stored?.id ?? ''}`).expect(403);
  });

  it('replaces a stage, deleting the old screenshot, and a new draft clears both stages', async () => {
    const id = await formJob();
    await saveFormDraft(id);
    await attach(id, 1).expect(200);
    await screenshot(id, 1).expect(200);
    const again = await attach(id, 1, 'before_submit', [{ label: 'Full name', value: 'Tolulope David' }]);
    expect(jobBody.parse(again.body).data.draft?.captures[0]).toMatchObject({ hasScreenshot: false, fields: [{ label: 'Full name', value: 'Tolulope David' }] });
    expect(readdirSync(dir)).toHaveLength(0);

    await screenshot(id, 1).expect(200);
    const resaved = await saveFormDraft(id);
    expect(resaved.draft).toMatchObject({ version: 2, captures: [] });
    expect(readdirSync(dir)).toHaveLength(0);
    expect(await db.prisma.applicationCapture.count()).toBe(0);
  });

  it('keeps the captures through approval and sending, and takes the after-submit page only after approval', async () => {
    const id = await formJob();
    await saveFormDraft(id);
    await attach(id, 1).expect(200);

    const early = await attach(id, 1, 'after_submit');
    expect(early.status).toBe(409);
    expect(errorBody.parse(early.body).message).toContain('only once the owner approved');

    const approved = await request(app).post(`/api/jobs/${id}/draft/approve`).set(OWNER).send({ version: 1 }).expect(200);
    expect(jobBody.parse(approved.body).data.draft).toMatchObject({ status: 'approved', version: 2 });
    expect(jobBody.parse(approved.body).data.draft?.captures.map((item) => item.stage)).toEqual(['before_submit']);

    // The approved form cannot be swapped for another one: that needs a new draft and a new approval.
    const swap = await attach(id, 2, 'before_submit');
    expect(swap.status).toBe(409);
    expect(errorBody.parse(swap.body).message).toContain('save the draft again');

    await attach(id, 2, 'after_submit', [{ label: 'Confirmation', value: 'Thanks, we received your application.' }]).expect(200);
    await screenshot(id, 2, PNG, 'after_submit').expect(200);
    const sent = await request(app).post(`/api/jobs/${id}/draft/sent`).set(AGENT).send({ version: 2 }).expect(200);
    expect(jobBody.parse(sent.body).data.draft?.captures.map((item) => [item.stage, item.hasScreenshot])).toEqual([
      ['before_submit', false],
      ['after_submit', true],
    ]);
  });

  it('records what an agent that sends itself entered, after the fact', async () => {
    const id = await formJob();
    await request(app).put('/api/instructions/general').set(OWNER).send({ instructions: null, sendPolicy: 'send' }).expect(200);
    await saveFormDraft(id, 'sent');
    await attach(id, 1).expect(200);
    await attach(id, 1, 'after_submit').expect(200);
  });
});

describe('approving a website form', () => {
  it('waits for the filled form; other channels are not affected', async () => {
    const id = await formJob();
    await saveFormDraft(id);
    const refused = await request(app).post(`/api/jobs/${id}/draft/approve`).set(OWNER).send({ version: 1 });
    expect(refused.status).toBe(409);
    expect(errorBody.parse(refused.body).message).toContain('has not attached the filled form');
    await attach(id, 1).expect(200);
    await request(app).post(`/api/jobs/${id}/draft/approve`).set(OWNER).send({ version: 1 }).expect(200);

    const emailJob = jobBody.parse(
      (await request(app).post('/api/jobs').set(AGENT).send({ url: 'https://lumen.example/jobs/1', title: 'Engineer', description: 'Engineer at Lumen. Email jobs@lumen.example.' }).expect(201)).body,
    ).data.id;
    await request(app).put(`/api/jobs/${emailJob}/draft`).set(AGENT).send({ channel: 'email', to: 'jobs@lumen.example', subject: 'Engineer role', text: FORM_TEXT }).expect(200);
    await request(app).post(`/api/jobs/${emailJob}/draft/approve`).set(OWNER).send({ version: 1 }).expect(200);
  });
});

describe('refusing bad captures', () => {
  it('refuses a wrong version, a missing draft, an unknown job and passwords or card numbers', async () => {
    const id = await formJob();
    expect((await attach(id, 1)).status).toBe(409);
    await saveFormDraft(id);
    expect((await attach(id, 7)).status).toBe(409);
    expect((await attach('no-such-job', 1)).status).toBe(404);

    const secret = await attach(id, 1, 'before_submit', [...FIELDS, { label: 'Password', value: 'hunter2' }, { label: 'Card number', value: '4242' }]);
    expect(secret.status).toBe(400);
    expect(errorBody.parse(secret.body).message).toContain('"Password", "Card number"');
    expect(await db.prisma.applicationCapture.count()).toBe(0);

    const badUrl = await request(app).put(`/api/jobs/${id}/draft/capture`).set(AGENT).send({ version: 1, stage: 'before_submit', pageUrl: 'javascript:alert(1)', fields: [] });
    expect(badUrl.status).toBe(400);
  });

  it('checks the screenshot by its bytes, its size, and that its fields came first', async () => {
    const id = await formJob();
    await saveFormDraft(id);
    expect((await screenshot(id, 1)).status).toBe(409);
    await attach(id, 1).expect(200);

    const text = await screenshot(id, 1, Buffer.from('not an image at all, just text pretending'));
    expect(text.status).toBe(400);
    expect(errorBody.parse(text.body).message).toContain('PNG, JPEG or WebP');
    const gif = await screenshot(id, 1, Buffer.from('GIF89a........', 'ascii'));
    expect(gif.status).toBe(400);
    const tooBig = await screenshot(id, 1, Buffer.concat([PNG, Buffer.alloc(5 * 1_048_576)]));
    expect(tooBig.status).toBe(413);
    const noVersion = await request(app).put(`/api/jobs/${id}/draft/capture/before_submit/screenshot`).set(AGENT).set('Content-Type', 'image/png').send(PNG);
    expect(noVersion.status).toBe(400);
    expect(readdirSync(dir)).toHaveLength(0);

    // Only the screenshot route reads more than 64 KB.
    const bigJson = await request(app).put(`/api/jobs/${id}/draft/capture`).set(AGENT).send({ version: 1, stage: 'before_submit', pageUrl: 'https://kora.example/apply', fields: Array.from({ length: 30 }, () => ({ label: 'Note', value: 'x'.repeat(4000) })) });
    expect(bigJson.status).toBe(413);
  });
});

describe('screenshot clean-up', () => {
  it('removes only old files no capture points to, and the message clean-up never looks there', async () => {
    const id = await formJob();
    await saveFormDraft(id);
    await attach(id, 1).expect(200);
    await screenshot(id, 1).expect(200);
    const kept = readdirSync(dir)[0] ?? '';
    writeFileSync(join(dir, 'orphan-old.png'), PNG);
    writeFileSync(join(dir, 'orphan-new.png'), PNG);
    const hourAgo = new Date(Date.now() - 60 * 60_000);
    utimesSync(join(dir, 'orphan-old.png'), hourAgo, hourAgo);
    utimesSync(join(dir, kept), hourAgo, hourAgo);

    expect(await removeOrphanScreenshots(db.prisma, dir, silentLogger)).toBe(1);
    expect(readdirSync(dir).sort()).toEqual([kept, 'orphan-new.png'].sort());
  });

  it('removes the capture with its job', async () => {
    const id = await formJob();
    await saveFormDraft(id);
    await attach(id, 1).expect(200);
    await db.prisma.jobPost.delete({ where: { id } });
    expect(await db.prisma.applicationCapture.count()).toBe(0);
  });
});
