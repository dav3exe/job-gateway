import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { GatewayEvents } from '../../src/lib/events.js';
import { EMPTY_PROFILE, profileDataSchema } from '../../src/schemas/profile.schema.js';
import { silentLogger } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const OWNER_KEY = 'owner-key-0123456789-0123456789-0123456789';
const AGENT_KEY = 'agent-key-0123456789-0123456789-0123456789';
const OWNER = { Authorization: `Bearer ${OWNER_KEY}` };
const AGENT = { Authorization: `Bearer ${AGENT_KEY}` };
type Key = typeof OWNER;

const profileBody = z.object({
  data: z.strictObject({
    profile: z.strictObject(profileDataSchema.shape),
    documents: z.array(z.strictObject({ id: z.string(), kind: z.string(), fileName: z.string(), bytes: z.number(), isMain: z.boolean(), addedBy: z.string(), createdAt: z.iso.datetime() })),
    missing: z.array(z.string()),
    needsCheck: z.boolean(),
    done: z.boolean(),
    empty: z.boolean(),
  }),
});
const changesBody = z.object({
  data: z.object({ items: z.array(z.strictObject({ id: z.string(), field: z.string(), before: z.unknown(), after: z.unknown(), ownerSaid: z.string().nullable(), agentName: z.string().nullable(), at: z.iso.datetime(), undone: z.boolean() })) }),
});
const stepsBody = z.object({ data: z.object({ steps: z.array(z.object({ id: z.string(), state: z.string(), required: z.boolean(), detail: z.string() })) }) });
const instructionsBody = z.object({ data: z.object({ profile: z.object({ done: z.boolean(), missing: z.array(z.string()), needsCheck: z.boolean(), todo: z.string().nullable() }) }) });

const JOB = { role: 'Nurse', company: 'Maple Grove Hospital', dates: '2020 to now', details: null };
const PDF = Buffer.from('%PDF-1.7 made up');

let db: TestDb;
let app: Express;
let dir: string;

beforeEach(() => {
  db = createTestDb();
  dir = mkdtempSync(join(tmpdir(), 'wag-profile-'));
  app = createApp({
    prisma: db.prisma,
    whatsapp: { status: () => 'open', logout: () => Promise.resolve() },
    apiKey: OWNER_KEY,
    agentApiKey: AGENT_KEY,
    logger: silentLogger,
    mediaDir: join(dir, 'media'),
    events: new GatewayEvents(),
  });
});

afterEach(async () => {
  await db.cleanup();
  rmSync(dir, { recursive: true, force: true });
});

const read = async (key: Key = OWNER) => profileBody.parse((await request(app).get('/api/profile').set(key).expect(200)).body).data;
const patch = async (key: Key, body: object, status = 200) => (await request(app).patch('/api/profile').set(key).send(body).expect(status)).body as unknown;
const saved = async (key: Key, body: object) => profileBody.parse(await patch(key, body)).data;
const upload = async (key: Key, bytes: Buffer, { kind = 'cv', fileName = 'CV.pdf', status = 201 } = {}) =>
  (await request(app).post('/api/profile/documents').query({ kind, fileName }).set(key).set('Content-Type', 'application/octet-stream').send(bytes).expect(status)).body as unknown;
const changes = async () => changesBody.parse((await request(app).get('/api/profile/changes').set(OWNER).expect(200)).body).data.items;
const step = async () => stepsBody.parse((await request(app).get('/api/onboarding').set(OWNER).expect(200)).body).data.steps.find((item) => item.id === 'profile');
const todo = async () => instructionsBody.parse((await request(app).get('/api/instructions').set(AGENT).expect(200)).body).data.profile.todo;

describe('the owner fills it in', () => {
  it('starts empty and is done with a name, an email and one past job, with nothing to check', async () => {
    expect(await read()).toEqual({ profile: EMPTY_PROFILE, documents: [], missing: ['fullName', 'email', 'experience'], needsCheck: false, done: false, empty: true });
    await saved(OWNER, { callName: ' Sam ', fullName: 'Sam Rivera' });
    expect(await read()).toMatchObject({ profile: { callName: 'Sam', fullName: 'Sam Rivera' }, missing: ['email', 'experience'], empty: false });
    expect(await saved(OWNER, { email: 'sam@example.com', work: [JOB] })).toMatchObject({ missing: [], needsCheck: false, done: true });
    expect(await changes()).toEqual([]);
  });

  it('takes a CV in place of a past job, and empty text as not filled in', async () => {
    await saved(OWNER, { fullName: 'Sam Rivera', email: 'sam@example.com' });
    expect(profileBody.parse(await upload(OWNER, PDF)).data.done).toBe(true);
    expect(await saved(OWNER, { email: '  ' })).toMatchObject({ profile: { email: null }, missing: ['email'], done: false });
  });

  it('refuses what it should not keep', async () => {
    await patch(OWNER, { email: 'not an address' }, 400);
    await patch(OWNER, {}, 400);
    await patch(OWNER, { nickname: 'x' }, 400);
    await patch(OWNER, { work: [{ ...JOB, role: ' ' }] }, 400);
    await patch(OWNER, { certificates: [{ name: 'Passport number', details: 'X1' }] }, 400);
    await patch(OWNER, { links: [{ label: 'My password', url: 'x' }] }, 400);
    expect((await read()).empty).toBe(true);
  });

  it('keeps both of two changes sent at the same moment', async () => {
    await Promise.all([saved(OWNER, { fullName: 'Sam Rivera' }), saved(OWNER, { phone: '555 0142' }), saved(OWNER, { skills: ['Triage'] })]);
    expect((await read()).profile).toMatchObject({ fullName: 'Sam Rivera', phone: '555 0142', skills: ['Triage'] });
  });

  it('takes a work history longer than an ordinary request', async () => {
    const work = Array.from({ length: 40 }, () => ({ ...JOB, details: 'x'.repeat(2_000) }));
    expect((await saved(OWNER, { work })).profile.work).toHaveLength(40);
  });
});

describe('an agent fills it in', () => {
  it('may fill in empty fields from what it knows, and the owner checks them once', async () => {
    expect(await todo()).toContain('update_profile');
    expect(await step()).toMatchObject({ state: 'needs_you', required: true });
    expect(await saved(AGENT, { fullName: 'Sam Rivera', email: 'sam@example.com', work: [JOB], agentName: 'Test Agent' })).toMatchObject({ missing: [], needsCheck: true, done: false });
    expect(await todo()).toContain('confirm_profile');
    expect((await step())?.detail).toContain('Check');

    await request(app).post('/api/profile/check').set(AGENT).send({}).expect(400);
    await request(app).post('/api/profile/check').set(AGENT).send({ ownerSaid: 'Yes, that is right.' }).expect(200);
    expect(await read()).toMatchObject({ needsCheck: false, done: true });
    expect(await todo()).toBeNull();
    expect(await step()).toMatchObject({ state: 'done' });
  });

  it('never changes what is filled in, or a finished profile, without the owner asking', async () => {
    await saved(OWNER, { fullName: 'Sam Rivera' });
    await patch(AGENT, { fullName: 'Someone Else' }, 409);
    await patch(AGENT, { fullName: 'Someone Else', phone: '1' }, 409);
    await saved(OWNER, { email: 'sam@example.com', work: [JOB] });
    await patch(AGENT, { phone: '555 0142' }, 409);
    expect((await read()).profile).toMatchObject({ fullName: 'Sam Rivera', phone: null });
  });

  it('changes anything the owner asks for at once, with nothing to approve', async () => {
    await saved(OWNER, { fullName: 'Sam Rivera', email: 'sam@example.com', work: [JOB], phone: '555 0199' });
    expect(await saved(AGENT, { phone: '555 0142', ownerSaid: 'I have a new number.', agentName: 'Test Agent' })).toMatchObject({ profile: { phone: '555 0142' }, needsCheck: false, done: true });
    expect(await changes()).toMatchObject([{ field: 'phone', before: '555 0199', after: '555 0142', ownerSaid: 'I have a new number.', agentName: 'Test Agent', undone: false }]);
  });

  it('keeps no trace of a change that changes nothing', async () => {
    await saved(OWNER, { skills: ['Triage'] });
    await saved(AGENT, { skills: ['Triage'], ownerSaid: 'Add triage.' });
    expect(await changes()).toEqual([]);
  });
});

describe('taking a change back', () => {
  const undo = (id: string, key: Key = OWNER) => request(app).post(`/api/profile/changes/${id}/undo`).set(key);

  it('puts the old value back, also a list or an empty field', async () => {
    await saved(OWNER, { skills: ['Triage'] });
    await saved(AGENT, { skills: ['Triage', 'Excel'], ownerSaid: 'Add Excel.' });
    await saved(AGENT, { phone: '555 0142', ownerSaid: 'My number.' });
    for (const change of await changes()) await undo(change.id).expect(200);
    expect((await read()).profile).toMatchObject({ skills: ['Triage'], phone: null });
    expect((await changes()).every((change) => change.undone)).toBe(true);
  });

  it('never overwrites something newer', async () => {
    await saved(AGENT, { phone: '1', ownerSaid: 'One.' });
    const [change] = await changes();
    await saved(OWNER, { phone: '2' });
    await undo(change?.id ?? '').expect(409);
    expect((await read()).profile.phone).toBe('2');
    await undo('missing').expect(404);
  });

  it('is the owner\'s alone, like the list of changes and removing a document', async () => {
    await saved(AGENT, { phone: '1', ownerSaid: 'One.' });
    const [change] = await changes();
    await undo(change?.id ?? '', AGENT).expect(403);
    await request(app).get('/api/profile/changes').set(AGENT).expect(403);
    await upload(OWNER, PDF);
    await request(app).delete(`/api/profile/documents/${(await read()).documents[0]?.id ?? ''}`).set(AGENT).expect(403);
  });
});

describe('documents', () => {
  const documentOf = async (id: string) => z.object({ data: z.object({ path: z.string() }) }).parse((await request(app).get(`/api/profile/documents/${id}`).set(AGENT).expect(200)).body).data.path;

  it('keeps the file under a safe name in the profile folder, and removes it', async () => {
    const { documents } = profileBody.parse(await upload(AGENT, PDF, { fileName: '..\\..\\Sam: CV.pdf' })).data;
    expect(documents).toMatchObject([{ fileName: 'Sam CV.pdf', isMain: true, addedBy: 'agent', bytes: PDF.length }]);
    const id = documents[0]?.id ?? '';
    const path = await documentOf(id);
    expect(path).toBe(join(dir, 'profile', id, 'Sam CV.pdf'));
    expect(readFileSync(path)).toEqual(PDF);
    await request(app).delete(`/api/profile/documents/${id}`).set(OWNER).expect(200);
    expect(existsSync(path)).toBe(false);
    await request(app).get(`/api/profile/documents/${id}`).set(AGENT).expect(404);
  });

  it('refuses a file that only claims to be a PDF, an empty one and an unknown kind', async () => {
    await upload(OWNER, Buffer.from('MZ not a PDF'), { status: 400 });
    await upload(OWNER, Buffer.alloc(0), { status: 400 });
    await upload(OWNER, PDF, { kind: 'photo', status: 400 });
    await upload(OWNER, Buffer.concat([PDF, Buffer.alloc(10 * 1_048_576)]), { status: 413 });
    expect((await read()).documents).toEqual([]);
  });

  it('has one main CV: the first, then the chosen one, then the one that is left', async () => {
    await upload(OWNER, PDF, { fileName: 'letter.pdf', kind: 'cover_letter' });
    await upload(OWNER, PDF, { fileName: 'one.pdf' });
    await upload(OWNER, PDF, { fileName: 'two.pdf' });
    const main = async () => (await read()).documents.filter((document) => document.isMain).map((document) => document.fileName);
    const idOf = async (name: string) => (await read()).documents.find((document) => document.fileName === name)?.id ?? '';
    expect(await main()).toEqual(['one.pdf']);
    await request(app).patch(`/api/profile/documents/${await idOf('two.pdf')}`).set(AGENT).send({ isMain: true }).expect(200);
    expect(await main()).toEqual(['two.pdf']);
    await request(app).patch(`/api/profile/documents/${await idOf('letter.pdf')}`).set(OWNER).send({ isMain: true }).expect(400);
    await request(app).delete(`/api/profile/documents/${await idOf('two.pdf')}`).set(OWNER).expect(200);
    expect(await main()).toEqual(['one.pdf']);
  });
});
