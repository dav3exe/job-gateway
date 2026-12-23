import { proto } from '@whiskeysockets/baileys';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { NormalizedEvent } from '../../src/schemas/normalized-event.schema.js';
import { IngestService } from '../../src/services/ingest.service.js';
import { ownJids } from '../../src/whatsapp/baileys-adapter.js';
import { chatRefFromHistoryChat, normalizeMessage } from '../../src/whatsapp/normalize.js';
import { loadHistoryFixture, loadMessageFixture, silentLogger, syntheticMessage } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const RULES = { targetGroupName: 'reerac', selfMarker: 'testing 1 2 3' };

function events(...messages: Parameters<typeof normalizeMessage>[0][]): NormalizedEvent[] {
  return messages.flatMap((message) => {
    const result = normalizeMessage(message);
    return result.ok ? [result.event] : [];
  });
}

/** The real history fixture with its redacted group name replaced, so the name rule can match. */
function historyWithGroupName(name: string) {
  const history = loadHistoryFixture('history-initial-bootstrap.json');
  return { ...history, chats: history.chats.map((chat) => (chat.id === '934ac5b5@g.us' ? { ...chat, name } : chat)) };
}

let db: TestDb;
let ingest: IngestService;

beforeEach(() => {
  db = createTestDb();
  ingest = new IngestService(db.prisma, RULES, silentLogger);
});

afterEach(async () => {
  await db.cleanup();
});

describe('IngestService', () => {
  it('discovers an unmonitored chat but does not store its messages', async () => {
    const stats = await ingest.ingest(events(loadMessageFixture('self-forwarded-job.json')), 'live');

    expect(stats).toMatchObject({ stored: 0, unmonitored: 1 });
    expect(await db.prisma.message.count()).toBe(0);
    const chat = await db.prisma.chat.findFirstOrThrow();
    expect(chat).toMatchObject({ jid: '51779746@lid', altJid: '05d2cd9d@s.whatsapp.net', monitored: false, role: null });
  });

  it('marks the target group from history chats and stores its history posts', async () => {
    const history = historyWithGroupName('Reerac Group 5');
    await ingest.upsertChats(history.chats.flatMap((chat) => chatRefFromHistoryChat(chat) ?? []));

    const stats = await ingest.ingest(events(...history.messages), 'history');

    expect(stats).toMatchObject({ stored: 4, duplicates: 0 });
    const group = await db.prisma.chat.findUniqueOrThrow({ where: { jid: '934ac5b5@g.us' } });
    expect(group).toMatchObject({ monitored: true, role: 'job_source', type: 'group' });
    // History arrives newest first, so newest-first ordering matches the fixture order.
    const stored = await db.prisma.message.findMany({ where: { chatId: group.id }, orderBy: { sentAt: 'desc' } });
    expect(stored.map((message) => [message.type, message.origin, message.senderJid])).toEqual([
      ['text', 'history', 'd71bc964@lid'],
      ['text', 'history', 'd71bc964@lid'],
      ['image', 'history', 'd71bc964@lid'],
      ['image', 'history', 'd71bc964@lid'],
    ]);
  });

  it('keeps an owner-unwatched target group unwatched when the group list syncs again', async () => {
    const refs = [{ jid: '934ac5b5@g.us', type: 'group' as const, name: 'Reerac Group 5' }];
    await ingest.upsertChats(refs);
    await db.prisma.chat.update({ where: { jid: '934ac5b5@g.us' }, data: { monitored: false, role: null } });

    await ingest.upsertChats(refs);

    expect(await db.prisma.chat.findUniqueOrThrow({ where: { jid: '934ac5b5@g.us' } })).toMatchObject({ monitored: false, role: null });
  });

  it('does not mark groups whose name does not match', async () => {
    const history = historyWithGroupName('Family');
    await ingest.upsertChats(history.chats.flatMap((chat) => chatRefFromHistoryChat(chat) ?? []));

    const stats = await ingest.ingest(events(...history.messages), 'history');

    expect(stats).toMatchObject({ stored: 0, unmonitored: 4 });
  });

  it('stores each message once when the same events arrive again (history, then live, then offline)', async () => {
    const history = historyWithGroupName('reerac group 5');
    await ingest.upsertChats(history.chats.flatMap((chat) => chatRefFromHistoryChat(chat) ?? []));
    const batch = events(...history.messages);

    await ingest.ingest(batch, 'history');
    const second = await ingest.ingest(batch, 'live');
    const third = await ingest.ingest(batch, 'offline');

    expect(second).toMatchObject({ stored: 0, duplicates: 4 });
    expect(third).toMatchObject({ stored: 0, duplicates: 4 });
    expect(await db.prisma.message.count()).toBe(4);
  });

  it('marks the other number as "self" when the marker arrives, and stores it and later messages', async () => {
    const marker = syntheticMessage({
      remoteJid: '51779746@lid',
      remoteJidAlt: '05d2cd9d@s.whatsapp.net',
      message: { conversation: 'Testing, 1 2 3!' },
    });

    await ingest.ingest(events(marker), 'live');
    const stats = await ingest.ingest(events(loadMessageFixture('self-forwarded-job.json')), 'live');

    expect(stats).toMatchObject({ stored: 1 });
    const chat = await db.prisma.chat.findUniqueOrThrow({ where: { jid: '51779746@lid' } });
    expect(chat).toMatchObject({ role: 'self', monitored: true });
    expect(await db.prisma.message.count({ where: { chatId: chat.id } })).toBe(2);
    const forwarded = await db.prisma.message.findFirstOrThrow({ where: { isForwarded: true } });
    expect(forwarded.text).toBe('[redacted:1038 chars]');
  });

  it('ignores the marker phrase when I send it myself', async () => {
    const marker = syntheticMessage({ remoteJid: '51779746@lid', fromMe: true, message: { conversation: 'testing 1 2 3' } });

    await ingest.ingest(events(marker), 'live');

    expect(await db.prisma.chat.findFirstOrThrow()).toMatchObject({ role: null, monitored: false });
  });

  it('watches the linked number’s own chat and names it Yourself, whatever WhatsApp calls it', async () => {
    const own = ['05d2cd9d@s.whatsapp.net', '51779746@lid'];
    await ingest.setOwnNumber(own);
    await ingest.upsertChats([{ jid: '51779746@lid', altJid: '05d2cd9d@s.whatsapp.net', type: 'individual', name: 'Sam' }]);

    const stats = await ingest.ingest(events(syntheticMessage({ remoteJid: '51779746@lid', message: { conversation: 'ask about the night shift' } })), 'live');

    expect(stats).toMatchObject({ stored: 1 });
    expect(await db.prisma.chat.count()).toBe(1);
    expect(await db.prisma.chat.findFirstOrThrow()).toMatchObject({ name: 'Yourself', role: 'self', monitored: true });
  });

  it('keeps another number of the owner’s, and the chat of a number linked before, without the name', async () => {
    await ingest.seedSelf(['1@lid']);
    await ingest.setOwnNumber(['2@s.whatsapp.net']);
    await ingest.setOwnNumber(['3@s.whatsapp.net']);

    const chats = await db.prisma.chat.findMany({ orderBy: { jid: 'asc' }, select: { name: true, role: true } });
    expect(chats).toEqual([{ name: null, role: 'self' }, { name: null, role: 'self' }, { name: 'Yourself', role: 'self' }]);
  });

  it('knows the linked number by both identities, without the device number', () => {
    expect(ownJids({ id: '15550142:7@s.whatsapp.net', lid: '51779746:7@lid' })).toEqual(['15550142@s.whatsapp.net', '51779746@lid']);
    expect(ownJids({ id: '15550142:7@s.whatsapp.net' })).toEqual(['15550142@s.whatsapp.net']);
    expect(ownJids(undefined)).toEqual([]);
  });

  it('treats a message under the phone JID as the same chat as the LID-addressed one', async () => {
    await ingest.seedSelf(['51779746@lid', '05d2cd9d@s.whatsapp.net']);
    const viaPhoneJid = syntheticMessage({ remoteJid: '05d2cd9d@s.whatsapp.net', message: { conversation: 'hello' } });

    const stats = await ingest.ingest(events(viaPhoneJid), 'offline');

    expect(stats).toMatchObject({ stored: 1 });
    expect(await db.prisma.chat.count()).toBe(1);
    expect(await db.prisma.message.findFirstOrThrow()).toMatchObject({ origin: 'offline', text: 'hello' });
  });

  it('synthetic: applies an edit and a delete-for-everyone to a stored message', async () => {
    await ingest.seedSelf(['51779746@lid']);
    const original = syntheticMessage({ remoteJid: '51779746@lid', id: 'ORIG', message: { conversation: 'deadline Monday' } });
    const edit = syntheticMessage({
      remoteJid: '51779746@lid',
      message: {
        protocolMessage: {
          type: proto.Message.ProtocolMessage.Type.MESSAGE_EDIT,
          key: { id: 'ORIG' },
          editedMessage: { conversation: 'deadline Friday' },
        },
      },
    });
    const revoke = syntheticMessage({
      remoteJid: '51779746@lid',
      message: { protocolMessage: { type: proto.Message.ProtocolMessage.Type.REVOKE, key: { id: 'ORIG' } } },
    });

    await ingest.ingest(events(original, edit), 'live');
    const afterEdit = await db.prisma.message.findFirstOrThrow({ where: { waMessageId: 'ORIG' } });
    const revokeStats = await ingest.ingest(events(revoke), 'live');
    const afterRevoke = await db.prisma.message.findFirstOrThrow({ where: { waMessageId: 'ORIG' } });

    expect(afterEdit.text).toBe('deadline Friday');
    expect(afterEdit.editedAt).toBeInstanceOf(Date);
    expect(revokeStats.revoked).toBe(1);
    expect(afterRevoke.text).toBeNull();
    expect(afterRevoke.deletedAt).toBeInstanceOf(Date);
  });

  it('synthetic: an edit for a message that was never stored is counted, not thrown', async () => {
    await ingest.seedSelf(['51779746@lid']);
    const edit = syntheticMessage({
      remoteJid: '51779746@lid',
      message: {
        protocolMessage: {
          type: proto.Message.ProtocolMessage.Type.MESSAGE_EDIT,
          key: { id: 'NEVER_STORED' },
          editedMessage: { conversation: 'x' },
        },
      },
    });

    const stats = await ingest.ingest(events(edit), 'live');

    expect(stats).toMatchObject({ edited: 0, missingTarget: 1 });
  });
});
