import { proto } from '@whiskeysockets/baileys';
import { describe, expect, it } from 'vitest';
import { chatRefFromHistoryChat, normalizeMessage } from '../../src/whatsapp/normalize.js';
import { loadHistoryFixture, loadMessageFixture, syntheticMessage } from '../helpers/fixtures.js';

function expectEvent(result: ReturnType<typeof normalizeMessage>) {
  if (!result.ok) throw new Error(`expected an event, got skip: ${result.reason}`);
  return result.event;
}

describe('normalizeMessage with real captured payloads', () => {
  it('turns a forwarded job post from the other number into a text message with both chat identities', () => {
    const event = expectEvent(normalizeMessage(loadMessageFixture('self-forwarded-job.json')));

    expect(event.kind).toBe('message');
    if (event.kind !== 'message') return;
    expect(event.chat).toEqual({ jid: '51779746@lid', altJid: '05d2cd9d@s.whatsapp.net', type: 'individual' });
    expect(event.type).toBe('text');
    expect(event.isForwarded).toBe(true);
    expect(event.fromMe).toBe(false);
    expect(event.senderJid).toBeUndefined();
    expect(event.text).toBe('[redacted:1038 chars]');
    expect(event.waMessageId).toBe('3A695FC7695BE6959926');
    expect(event.sentAt).toBeInstanceOf(Date);
  });

  it('normalizes a message delivered after being offline the same way as a live one', () => {
    const event = expectEvent(normalizeMessage(loadMessageFixture('self-offline-append.json')));

    expect(event.kind).toBe('message');
    if (event.kind !== 'message') return;
    expect(event.isForwarded).toBe(false);
    expect(event.chat.jid).toBe('51779746@lid');
  });

  it('skips linked-device sync traffic (history sync notification)', () => {
    const result = normalizeMessage(loadMessageFixture('protocol-history-sync.json'));

    expect(result).toEqual({ ok: false, reason: `protocol:${String(proto.Message.ProtocolMessage.Type.HISTORY_SYNC_NOTIFICATION)}` });
  });

  it('reads group posts from history: text and image posts with the sender identity, and skips system stubs', () => {
    const history = loadHistoryFixture('history-initial-bootstrap.json');
    const results = history.messages.map((message) => normalizeMessage(message));

    expect(results[0]).toEqual({ ok: false, reason: 'system stub' });
    const events = results.filter((result) => result.ok).map((result) => result.event);
    expect(events.map((event) => (event.kind === 'message' ? event.type : event.kind))).toEqual([
      'text',
      'text',
      'image',
      'image',
    ]);
    for (const event of events) {
      expect(event.chat).toEqual({ jid: '934ac5b5@g.us', type: 'group' });
      if (event.kind === 'message') expect(event.senderJid).toBe('d71bc964@lid');
    }
    const image = events[2];
    if (image?.kind !== 'message') throw new Error('expected an image message');
    expect(image.media?.mimetype).toMatch(/^image\//);
  });

  it('keeps the group name from history chats so the target group can be recognised before any live message', () => {
    const history = loadHistoryFixture('history-initial-bootstrap.json');
    const [group] = history.chats;
    if (!group) throw new Error('fixture has no chats');

    expect(chatRefFromHistoryChat(group)).toEqual({ jid: '934ac5b5@g.us', type: 'group', name: '[redacted:14 chars]' });
  });
});

describe('normalizeMessage with synthetic payloads (event types not yet captured live)', () => {
  const chat = { remoteJid: '111@lid', remoteJidAlt: '222@s.whatsapp.net' };

  it('synthetic: a delete-for-everyone becomes a revoke of the target message', () => {
    const event = expectEvent(
      normalizeMessage(
        syntheticMessage({
          ...chat,
          message: { protocolMessage: { type: proto.Message.ProtocolMessage.Type.REVOKE, key: { id: 'ORIGINAL1' } } },
        }),
      ),
    );

    expect(event).toMatchObject({ kind: 'revoke', targetWaMessageId: 'ORIGINAL1' });
  });

  it('synthetic: an edit carries the new text and the edit time', () => {
    const event = expectEvent(
      normalizeMessage(
        syntheticMessage({
          ...chat,
          message: {
            protocolMessage: {
              type: proto.Message.ProtocolMessage.Type.MESSAGE_EDIT,
              key: { id: 'ORIGINAL1' },
              editedMessage: { conversation: 'corrected deadline: Friday' },
              timestampMs: 1_764_684_100_000,
            },
          },
        }),
      ),
    );

    expect(event).toEqual({
      kind: 'edit',
      chat: { jid: '111@lid', altJid: '222@s.whatsapp.net', type: 'individual' },
      targetWaMessageId: 'ORIGINAL1',
      text: 'corrected deadline: Friday',
      editedAt: new Date(1_764_684_100_000),
    });
  });

  it('synthetic: reactions are skipped, not stored as messages', () => {
    const result = normalizeMessage(
      syntheticMessage({ ...chat, message: { reactionMessage: { text: 'x', key: { id: 'ORIGINAL1' } } } }),
    );

    expect(result).toEqual({ ok: false, reason: 'reactionMessage' });
  });

  it('synthetic: status updates are out of scope', () => {
    const result = normalizeMessage(syntheticMessage({ remoteJid: 'status@broadcast', message: { conversation: 'hi' } }));

    expect(result).toEqual({ ok: false, reason: 'unsupported chat' });
  });

  it('synthetic: a message without an id is skipped instead of crashing', () => {
    const result = normalizeMessage(syntheticMessage({ ...chat, id: null, message: { conversation: 'hi' } }));

    expect(result).toEqual({ ok: false, reason: 'missing message id' });
  });

  it('synthetic: an unknown content type is kept as "unsupported"', () => {
    const event = expectEvent(
      normalizeMessage(syntheticMessage({ ...chat, message: { eventMessage: { name: 'Meetup' } } })),
    );

    expect(event).toMatchObject({ kind: 'message', type: 'unsupported' });
  });

  it('synthetic: a protobuf Long timestamp is converted like a number', () => {
    const event = expectEvent(
      normalizeMessage(
        syntheticMessage({ ...chat, timestamp: { toNumber: () => 1_764_684_000 }, message: { conversation: 'hi' } }),
      ),
    );

    expect(event.kind === 'message' ? event.sentAt.toISOString() : '').toBe('2025-12-02T14:00:00.000Z');
  });
});
