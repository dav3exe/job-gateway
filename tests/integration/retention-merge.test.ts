import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Prisma, PrismaClient } from '../../src/lib/prisma.js';
import { mergeChats } from '../../src/models/chat.model.js';
import { IngestService } from '../../src/services/ingest.service.js';
import { MessageService } from '../../src/services/message.service.js';
import { RetentionService } from '../../src/services/retention.service.js';
import { normalizeMessage } from '../../src/whatsapp/normalize.js';
import { silentLogger, syntheticMessage } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const LID = '51779746@lid';
const PHONE = '05d2cd9d@s.whatsapp.net';
const NOW = new Date('2026-12-02T12:00:00Z');
const DAY = 86_400;

let db: TestDb;
let ingest: IngestService;
let mediaDir: string;

function text(remoteJid: string, id: string, daysAgo: number, body = 'hello', remoteJidAlt?: string) {
  const result = normalizeMessage(
    syntheticMessage({
      remoteJid,
      remoteJidAlt,
      id,
      timestamp: NOW.getTime() / 1000 - daysAgo * DAY,
      message: { conversation: body },
    }),
  );
  if (!result.ok) throw new Error(result.reason);
  return result.event;
}

beforeEach(() => {
  db = createTestDb();
  ingest = new IngestService(db.prisma, { targetGroupName: 'reerac', selfMarker: 'testing 1 2 3' }, silentLogger);
  mediaDir = mkdtempSync(join(tmpdir(), 'wag-retention-'));
});

afterEach(async () => {
  await db.cleanup();
  rmSync(mediaDir, { recursive: true, force: true });
});

describe('merging a chat stored under both identities', () => {
  it('folds the two rows into one, keeps every message once and keeps the self role', async () => {
    // Seen first under the LID only, then separately under the phone JID only.
    await ingest.seedSelf([LID]);
    await ingest.ingest([text(LID, 'A', 1), text(LID, 'SHARED', 1)], 'live');
    const phoneChat = await db.prisma.chat.create({ data: { jid: PHONE, type: 'individual' } });
    await db.prisma.message.createMany({
      data: [
        { chatId: phoneChat.id, waMessageId: 'B', fromMe: false, type: 'text', text: 'b', sentAt: NOW, origin: 'live' },
        { chatId: phoneChat.id, waMessageId: 'SHARED', fromMe: false, type: 'text', text: 's', sentAt: NOW, origin: 'live' },
      ],
    });

    // WhatsApp now links the two identities on one message.
    const stats = await ingest.ingest([text(LID, 'C', 0, 'hi', PHONE)], 'live');

    const chats = await db.prisma.chat.findMany();
    expect(chats).toHaveLength(1);
    expect(chats[0]).toMatchObject({ jid: LID, altJid: PHONE, role: 'self', monitored: true });
    const ids = (await db.prisma.message.findMany({ orderBy: { waMessageId: 'asc' } })).map((m) => m.waMessageId);
    expect(ids).toEqual(['A', 'B', 'C', 'SHARED']);
    expect(stats.stored).toBe(1);
  });

  it('keeps the job the owner acted on when both rows hold the same post, and moves leads to the kept copy', async () => {
    const keep = await db.prisma.chat.create({ data: { jid: LID, type: 'individual' } });
    const drop = await db.prisma.chat.create({ data: { jid: PHONE, type: 'individual' } });
    const post = (chatId: string, waMessageId: string) =>
      db.prisma.message.create({ data: { chatId, waMessageId, fromMe: false, type: 'text', text: 'job', sentAt: NOW, origin: 'live' } });
    // ONLY_DROP: the dropped copy alone has a job. BOTH: each copy has one, the dropped one applied to.
    const keptOnly = await post(keep.id, 'ONLY_DROP');
    const dropOnly = await post(drop.id, 'ONLY_DROP');
    const keptBoth = await post(keep.id, 'BOTH');
    const dropBoth = await post(drop.id, 'BOTH');
    const moved = await db.prisma.jobPost.create({ data: { messageId: dropOnly.id, dedupeKey: 'a', status: 'shortlisted' } });
    const unread = await db.prisma.jobPost.create({ data: { messageId: keptBoth.id, dedupeKey: 'b', status: 'new' } });
    const applied = await db.prisma.jobPost.create({
      data: { messageId: dropBoth.id, dedupeKey: 'c', status: 'applied', statusChangedAt: NOW },
    });
    const lead = await db.prisma.jobPost.create({
      data: { originMessageId: dropOnly.id, url: 'https://example.com/lead', dedupeKey: 'd', kind: 'opportunity' },
    });

    await mergeChats(db.prisma, keep.id, drop.id);

    expect(await db.prisma.message.count()).toBe(2);
    expect(await db.prisma.jobPost.findUnique({ where: { id: moved.id } })).toMatchObject({ messageId: keptOnly.id });
    expect(await db.prisma.jobPost.findUnique({ where: { id: applied.id } })).toMatchObject({ messageId: keptBoth.id });
    expect(await db.prisma.jobPost.findUnique({ where: { id: unread.id } })).toBeNull();
    expect(await db.prisma.jobPost.findUnique({ where: { id: lead.id } })).toMatchObject({ originMessageId: keptOnly.id });
  });

  it('keeps the kept copy\'s job when the dropped copy\'s job was acted on less', async () => {
    const keep = await db.prisma.chat.create({ data: { jid: LID, type: 'individual' } });
    const drop = await db.prisma.chat.create({ data: { jid: PHONE, type: 'individual' } });
    const post = (chatId: string) =>
      db.prisma.message.create({ data: { chatId, waMessageId: 'SAME', fromMe: false, type: 'text', text: 'job', sentAt: NOW, origin: 'live' } });
    const keptCopy = await post(keep.id);
    const dropCopy = await post(drop.id);
    // Skipped later than the kept copy's job was applied to, but applied still wins.
    const applied = await db.prisma.jobPost.create({ data: { messageId: keptCopy.id, dedupeKey: 'a', status: 'applied' } });
    await db.prisma.jobPost.create({ data: { messageId: dropCopy.id, dedupeKey: 'b', status: 'skipped', statusChangedAt: NOW } });

    await mergeChats(db.prisma, keep.id, drop.id);

    expect((await db.prisma.jobPost.findMany()).map((job) => job.id)).toEqual([applied.id]);
  });

  it.each([
    ['the kept copy', 'applied', 'shortlisted'],
    ['the dropped copy', 'shortlisted', 'applied'],
  ])('keeps an applied job over one shortlisted later, when %s holds the applied one', async (_name, keptStatus, dropStatus) => {
    const keep = await db.prisma.chat.create({ data: { jid: LID, type: 'individual' } });
    const drop = await db.prisma.chat.create({ data: { jid: PHONE, type: 'individual' } });
    const at = (status: string) => (status === 'shortlisted' ? NOW : new Date(NOW.getTime() - DAY * 1000));
    for (const [chatId, status] of [[keep.id, keptStatus], [drop.id, dropStatus]] as const) {
      const copy = await db.prisma.message.create({ data: { chatId, waMessageId: 'SAME', fromMe: false, type: 'text', text: 'job', sentAt: NOW, origin: 'live' } });
      await db.prisma.jobPost.create({ data: { messageId: copy.id, dedupeKey: status, status, statusChangedAt: at(status) } });
    }

    await mergeChats(db.prisma, keep.id, drop.id);

    expect((await db.prisma.jobPost.findMany()).map((job) => job.status)).toEqual(['applied']);
  });
});

describe('purging a chat', () => {
  it('deletes its messages but keeps the posts of jobs acted on, with their jobs', async () => {
    await ingest.seedSelf([LID]);
    await ingest.ingest([text(LID, 'CHATTER', 1), text(LID, 'SKIPPED', 1), text(LID, 'APPLIED', 1)], 'live');
    const byWaId = async (waMessageId: string) => db.prisma.message.findFirstOrThrow({ where: { waMessageId } });
    await db.prisma.jobPost.create({ data: { messageId: (await byWaId('SKIPPED')).id, dedupeKey: 's', status: 'skipped' } });
    const applied = await db.prisma.jobPost.create({ data: { messageId: (await byWaId('APPLIED')).id, dedupeKey: 'a', status: 'applied' } });
    const chat = await db.prisma.chat.findFirstOrThrow();

    const result = await new MessageService(db.prisma, mediaDir).purgeChat(chat.id);

    expect(result).toEqual({ deleted: 2 });
    expect((await db.prisma.message.findMany()).map((m) => m.waMessageId)).toEqual(['APPLIED']);
    expect((await db.prisma.jobPost.findMany()).map((job) => job.id)).toEqual([applied.id]);
  });

  it('does not take cleared messages back when an app sends them again, but takes newer ones and live ones', async () => {
    await ingest.seedSelf([LID]);
    await ingest.ingest([text(LID, 'APPLIED', 5), text(LID, 'OLD', 3), text(LID, 'NEWEST', 2)], 'live');
    const applied = await db.prisma.message.findFirstOrThrow({ where: { waMessageId: 'APPLIED' } });
    await db.prisma.jobPost.create({ data: { messageId: applied.id, dedupeKey: 'a', status: 'applied' } });
    const chat = await db.prisma.chat.findFirstOrThrow();
    const messages = new MessageService(db.prisma, mediaDir);
    await messages.purgeChat(chat.id);
    // Clearing again, with only the kept older post left, must not move the place back.
    await messages.purgeChat(chat.id);

    // The gateway starts again and catches up from the kept post.
    await ingest.ingest([text(LID, 'APPLIED', 5), text(LID, 'OLD', 3), text(LID, 'NEWEST', 2), text(LID, 'MISSED', 1)], 'offline');
    await ingest.ingest([text(LID, 'LIVE', 2)], 'live');

    const ids = (await db.prisma.message.findMany({ orderBy: { waMessageId: 'asc' } })).map((m) => m.waMessageId);
    expect(ids).toEqual(['APPLIED', 'LIVE', 'MISSED']);
  });
});

describe('RetentionService', () => {
  async function seedOldAndNew() {
    await ingest.seedSelf([LID]);
    await ingest.ingest([text(LID, 'OLD', 40), text(LID, 'OLD_APPLIED', 40), text(LID, 'NEW', 2)], 'live');
    const applied = await db.prisma.message.findFirstOrThrow({ where: { waMessageId: 'OLD_APPLIED' } });
    await db.prisma.jobPost.create({ data: { messageId: applied.id, dedupeKey: 'k', status: 'applied' } });
    const old = await db.prisma.message.findFirstOrThrow({ where: { waMessageId: 'OLD' } });
    writeFileSync(join(mediaDir, `${old.id}.jpg`), 'x');
    await db.prisma.message.update({ where: { id: old.id }, data: { mediaPath: `${old.id}.jpg`, mediaStatus: 'downloaded' } });
    writeFileSync(join(mediaDir, 'stray.jpg'), 'x');
    return old;
  }

  it('deletes messages older than the window with their files, keeps applied jobs and newer messages', async () => {
    const old = await seedOldAndNew();

    const result = await new RetentionService(db.prisma, mediaDir, silentLogger).sweep(30, NOW);

    expect(result).toEqual({ deletedMessages: 1, deletedFiles: 2 });
    const left = (await db.prisma.message.findMany({ orderBy: { waMessageId: 'asc' } })).map((m) => m.waMessageId);
    expect(left).toEqual(['NEW', 'OLD_APPLIED']);
    expect(existsSync(join(mediaDir, `${old.id}.jpg`))).toBe(false);
    expect(existsSync(join(mediaDir, 'stray.jpg'))).toBe(false);
    expect(await db.prisma.jobPost.count({ where: { status: 'applied' } })).toBe(1);
  });

  it('keeps a post whose job is marked applied between reading the batch and deleting it', async () => {
    await ingest.seedSelf([LID]);
    await ingest.ingest([text(LID, 'OLD', 40)], 'live');
    const old = await db.prisma.message.findFirstOrThrow({ where: { waMessageId: 'OLD' } });
    const job = await db.prisma.jobPost.create({ data: { messageId: old.id, dedupeKey: 'k', status: 'new' } });
    // The owner marks the job applied right after the sweep has read its batch. Only what a sweep calls is here.
    let marked = false;
    const racing = {
      chat: db.prisma.chat,
      message: {
        findMany: async (args: Prisma.MessageFindManyArgs) => {
          const rows = await db.prisma.message.findMany(args);
          if (!marked) await db.prisma.jobPost.update({ where: { id: job.id }, data: { status: 'applied' } });
          marked = true;
          return rows;
        },
        findFirst: (args: Prisma.MessageFindFirstArgs) => db.prisma.message.findFirst(args),
        deleteMany: (args: Prisma.MessageDeleteManyArgs) => db.prisma.message.deleteMany(args),
      },
    } as unknown as PrismaClient;

    const result = await new RetentionService(racing, mediaDir, silentLogger).sweep(30, NOW);

    expect(result.deletedMessages).toBe(0);
    expect(await db.prisma.jobPost.findUnique({ where: { id: job.id } })).toMatchObject({ status: 'applied', messageId: old.id });
  });

  it('does nothing when retention is off (0 days)', async () => {
    await seedOldAndNew();

    const result = await new RetentionService(db.prisma, mediaDir, silentLogger).sweep(0, NOW);

    expect(result).toEqual({ deletedMessages: 0, deletedFiles: 0 });
    expect(await db.prisma.message.count()).toBe(3);
    expect(existsSync(join(mediaDir, 'stray.jpg'))).toBe(true);
  });
});
