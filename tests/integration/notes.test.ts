import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Express } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { GatewayEvents } from '../../src/lib/events.js';
import { MAX_NOTES, NoteService } from '../../src/services/note.service.js';
import { silentLogger } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const OWNER_KEY = 'owner-key-0123456789-0123456789-0123456789';
const AGENT_KEY = 'agent-key-0123456789-0123456789-0123456789';
const OWNER = { Authorization: `Bearer ${OWNER_KEY}` };
const AGENT = { Authorization: `Bearer ${AGENT_KEY}` };
type Key = typeof OWNER;

const note = z.strictObject({
  id: z.string(),
  text: z.string(),
  scope: z.string(),
  status: z.enum(['kept', 'removed']),
  createdBy: z.enum(['owner', 'agent']),
  ownerSaid: z.string().nullable(),
  agentName: z.string().nullable(),
  replacedText: z.string().nullable(),
  removedSaid: z.string().nullable(),
  removedBy: z.string().nullable(),
  isNew: z.boolean(),
  changedAt: z.iso.datetime(),
});
const noteBody = z.object({ data: note });
const listBody = z.object({ data: z.strictObject({ items: z.array(note) }) });
const errorBody = z.object({ message: z.string(), code: z.string() });
const instructionsBody = z.object({ data: z.object({ notes: z.array(z.strictObject({ id: z.string(), text: z.string(), scope: z.string() })) }) });

const SHORT = 'Keep application emails under 150 words.';
const SAID = 'These are too long.';

let db: TestDb;
let app: Express;

beforeEach(() => {
  db = createTestDb();
  app = createApp({
    prisma: db.prisma,
    whatsapp: { status: () => 'open', logout: () => Promise.resolve() },
    apiKey: OWNER_KEY,
    agentApiKey: AGENT_KEY,
    logger: silentLogger,
    mediaDir: join(tmpdir(), 'wag-notes-media-unused'),
    events: new GatewayEvents(),
  });
});

afterEach(async () => {
  await db.cleanup();
});

const post = async (key: Key, path: string, body: object, status: number) => (await request(app).post(`/api/notes${path}`).set(key).send(body).expect(status)).body as unknown;
const save = async (key: Key, body: object) => noteBody.parse(await post(key, '', body, 201)).data;
const list = async (key: Key = OWNER) => listBody.parse((await request(app).get('/api/notes').set(key).expect(200)).body).data.items;
const told = async () => instructionsBody.parse((await request(app).get('/api/instructions').set(AGENT).expect(200)).body).data.notes;

describe('saving a note', () => {
  it('needs the owner\'s words from an agent, and then every agent gets it at once', async () => {
    await post(AGENT, '', { text: SHORT }, 400);
    const saved = await save(AGENT, { text: SHORT, ownerSaid: SAID, agentName: 'Test Agent' });
    expect(saved).toMatchObject({ text: SHORT, scope: 'everything', status: 'kept', createdBy: 'agent', ownerSaid: SAID, agentName: 'Test Agent', isNew: true });
    expect(await told()).toEqual([{ id: saved.id, text: SHORT, scope: 'everything' }]);
  });

  it('takes one from the owner with no words, and is not new to them', async () => {
    expect(await save(OWNER, { text: 'Use Canadian spelling.', scope: 'web' })).toMatchObject({ createdBy: 'owner', scope: 'web', ownerSaid: null, isNew: false });
  });

  it('turns away a near copy, naming the note only by id to an agent', async () => {
    const { id } = await save(OWNER, { text: SHORT });
    const forAgent = errorBody.parse(await post(AGENT, '', { text: 'Always keep application emails under 150 words!', ownerSaid: SAID }, 409));
    expect(forAgent.message).toContain(id);
    const forOwner = errorBody.parse(await post(OWNER, '', { text: SHORT.toUpperCase() }, 409));
    expect(forOwner.message).toContain(SHORT);
    expect(forOwner.message).not.toContain(id);
  });

  it('refuses secrets, an unknown place, and text that is too long or empty', async () => {
    await post(AGENT, '', { text: 'My bank PIN is 1234.', ownerSaid: SAID }, 400);
    await post(OWNER, '', { text: SHORT, scope: 'fax' }, 400);
    await post(OWNER, '', { text: 'x'.repeat(301) }, 400);
    await post(OWNER, '', { text: '   ' }, 400);
    // Naming a secret is fine as long as none is given away.
    await save(OWNER, { text: 'Never type my password for me.' });
  });

  it('stops at the limit, also for notes sent at the same moment', async () => {
    const service = new NoteService(db.prisma);
    const texts = Array.from({ length: MAX_NOTES + 3 }, (_, at) => `Rule${String(at)} about topic${String(at)} always`);
    const results = await Promise.allSettled(texts.map((text) => service.save({ text }, 'owner')));
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(MAX_NOTES);
    expect(await list()).toHaveLength(MAX_NOTES);
  });
});

describe('changing and removing a note', () => {
  it('lets an agent reword one, and the owner sees what it said before', async () => {
    const { id } = await save(OWNER, { text: 'Keep emails short.' });
    const changed = await save(AGENT, { text: SHORT, replaces: id, ownerSaid: SAID });
    expect(changed).toMatchObject({ id, text: SHORT, replacedText: 'Keep emails short.', ownerSaid: SAID, isNew: true });
    expect(await list()).toHaveLength(1);
    await post(AGENT, '', { text: SHORT, replaces: 'missing', ownerSaid: SAID }, 404);
  });

  it('lets the owner edit one, which makes it theirs', async () => {
    const { id } = await save(AGENT, { text: SHORT, ownerSaid: SAID });
    await request(app).patch(`/api/notes/${id}`).set(AGENT).send({ text: 'Something else.' }).expect(403);
    await request(app).patch(`/api/notes/${id}`).set(OWNER).send({ scope: 'whatsapp' }).expect(200);
    expect((await list())[0]).toMatchObject({ scope: 'whatsapp', createdBy: 'agent', ownerSaid: SAID });
    await request(app).patch(`/api/notes/${id}`).set(OWNER).send({ text: 'Keep them under 100 words.' }).expect(200);
    expect((await list())[0]).toMatchObject({ text: 'Keep them under 100 words.', scope: 'whatsapp', createdBy: 'owner', ownerSaid: null });
    await request(app).patch(`/api/notes/${id}`).set(OWNER).send({}).expect(400);
  });

  it('takes a removed note away from agents, and gives it back on undo', async () => {
    const { id } = await save(OWNER, { text: SHORT });
    await post(OWNER, `/${id}/remove`, {}, 200);
    expect(await told()).toEqual([]);
    expect(await list()).toEqual([]);
    await post(OWNER, `/${id}/remove`, {}, 404);
    await post(OWNER, `/${id}/restore`, {}, 200);
    expect(await told()).toHaveLength(1);
  });

  it('shows the owner what an agent removed and why, for two weeks', async () => {
    const { id } = await save(OWNER, { text: SHORT });
    await post(AGENT, `/${id}/remove`, {}, 400);
    await post(AGENT, `/${id}/remove`, { ownerSaid: 'Any length is fine.', agentName: 'Test Agent' }, 200);
    expect(await list()).toMatchObject([{ id, status: 'removed', removedSaid: 'Any length is fine.', removedBy: 'Test Agent' }]);
    expect(await list(AGENT)).toEqual([]);
    await post(AGENT, `/${id}/restore`, {}, 403);
    expect((await new NoteService(db.prisma).list('owner', new Date(Date.now() + 15 * 86_400_000))).items).toEqual([]);
  });

  it('does not bring back a note there is already another one like', async () => {
    const { id } = await save(OWNER, { text: SHORT });
    await post(OWNER, `/${id}/remove`, {}, 200);
    await save(OWNER, { text: SHORT });
    await post(OWNER, `/${id}/restore`, {}, 409);
  });
});

it('is new until the owner has looked, and only the owner can say so', async () => {
  await save(AGENT, { text: SHORT, ownerSaid: SAID });
  await post(AGENT, '/seen', {}, 403);
  expect((await list())[0]?.isNew).toBe(true);
  await post(OWNER, '/seen', {}, 200);
  expect((await list())[0]?.isNew).toBe(false);
});
