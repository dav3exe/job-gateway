import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { IngestService } from '../../src/services/ingest.service.js';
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

  it('does nothing when retention is off (0 days)', async () => {
    await seedOldAndNew();

    const result = await new RetentionService(db.prisma, mediaDir, silentLogger).sweep(0, NOW);

    expect(result).toEqual({ deletedMessages: 0, deletedFiles: 0 });
    expect(await db.prisma.message.count()).toBe(3);
    expect(existsSync(join(mediaDir, 'stray.jpg'))).toBe(true);
  });
});
