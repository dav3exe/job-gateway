import { describe, expect, it, vi } from 'vitest';
import { mediaRouter } from '../../src/lib/media-router.js';
import { normalizeTelegramMessage, type TelegramMessageLike } from '../../src/telegram/normalize.js';
import { historySince } from '../../src/telegram/telegram-adapter.js';

/** Synthetic Telegram messages (shapes as the adapter extracts them; no real chat data). */
function message(overrides: Partial<TelegramMessageLike> = {}): TelegramMessageLike {
  return {
    chatId: '-1001234567890',
    chatKind: 'group',
    chatTitle: 'Lagos Tech Jobs',
    id: 42,
    date: 1_764_684_000,
    text: 'Hiring a backend developer, apply at https://jobs.example/1',
    out: false,
    forwarded: false,
    ...overrides,
  };
}

describe('normalizeTelegramMessage', () => {
  it('maps a group text post to a message event under a tg: chat id', () => {
    const event = normalizeTelegramMessage(message());

    expect(event).toEqual({
      kind: 'message',
      chat: { jid: 'tg:-1001234567890', type: 'group', name: 'Lagos Tech Jobs' },
      waMessageId: '42',
      fromMe: false,
      type: 'text',
      text: 'Hiring a backend developer, apply at https://jobs.example/1',
      isForwarded: false,
      sentAt: new Date(1_764_684_000 * 1000),
    });
  });

  it('never keeps other people\'s private chats', () => {
    expect(normalizeTelegramMessage(message({ chatKind: 'private', chatTitle: undefined }))).toBeNull();
  });

  it('keeps your own Saved Messages as an individual chat, forwards included', () => {
    const event = normalizeTelegramMessage(message({ chatId: '555', chatKind: 'private', chatTitle: undefined, isSaved: true, out: true, forwarded: true }));

    expect(event).toMatchObject({
      chat: { jid: 'tg:555', type: 'individual', name: 'Saved Messages' },
      fromMe: true,
      isForwarded: true,
    });
  });

  it('marks a photo as an image with a Telegram media reference', () => {
    const event = normalizeTelegramMessage(message({ chatKind: 'channel', text: '', media: { kind: 'photo' } }));

    expect(event).toMatchObject({
      chat: { type: 'channel' },
      type: 'image',
      media: { mimetype: 'image/jpeg' },
      mediaRef: { kind: 'image', mediaKey: 'telegram', url: 'tg:-1001234567890/42' },
    });
    expect(event && 'text' in event ? event.text : undefined).toBeUndefined();
  });

  it.each([
    ['application/pdf', 'document', true],
    ['audio/ogg', 'audio', true],
    ['image/png', 'image', true],
    ['video/mp4', 'video', false],
  ] as const)('maps a %s file to %s (downloadable: %s)', (mimeType, type, downloadable) => {
    const event = normalizeTelegramMessage(message({ media: { kind: 'document', mimeType, size: 2048, fileName: 'job.pdf' } }));

    expect(event).toMatchObject({ type, media: { mimetype: mimeType, fileSize: 2048, fileName: 'job.pdf' } });
    expect(event && 'mediaRef' in event && event.mediaRef !== undefined).toBe(downloadable);
  });

  it('keeps forwards and replies', () => {
    expect(normalizeTelegramMessage(message({ forwarded: true, replyToId: 7 }))).toMatchObject({ isForwarded: true, quotedWaMessageId: '7' });
  });
});

describe('mediaRouter', () => {
  const file = Buffer.from('x');

  it('sends Telegram references to Telegram and the rest to WhatsApp', async () => {
    const whatsapp = { downloadMedia: vi.fn(() => Promise.resolve(file)) };
    const telegram = { downloadMedia: vi.fn(() => Promise.resolve(file)) };
    const router = mediaRouter(whatsapp, telegram);

    await router.downloadMedia({ kind: 'image', mediaKey: 'telegram', url: 'tg:-1/2' }, 10);
    await router.downloadMedia({ kind: 'image', mediaKey: 'abc', directPath: '/v/t62' }, 10);

    expect(telegram.downloadMedia).toHaveBeenCalledTimes(1);
    expect(whatsapp.downloadMedia).toHaveBeenCalledTimes(1);
  });

  it('fails a Telegram download clearly when Telegram is off', async () => {
    const router = mediaRouter({ downloadMedia: () => Promise.resolve(file) });

    await expect(router.downloadMedia({ kind: 'image', mediaKey: 'telegram', url: 'tg:-1/2' }, 10)).rejects.toThrow('Telegram is not enabled');
  });
});

/**
 * Stands in for getHistory on a chat holding messages 1..count: like Telegram, newest first, ids above minId and
 * below the offset id only, at most 100 a page, and next pointing at the oldest message of the page.
 */
function fakeHistory(count: number, minId: number) {
  const calls: (number | undefined)[] = [];
  const getPage = (offset: { id: number; date: number } | undefined) => {
    calls.push(offset?.id);
    const ids: number[] = [];
    for (let id = (offset ? offset.id : count + 1) - 1; id > minId && ids.length < 100; id -= 1) ids.push(id);
    const page = ids.map((id) => ({ id }));
    const last = page.at(-1);
    return Promise.resolve(Object.assign(page, { next: last ? { id: last.id, date: last.id } : undefined }));
  };
  return { getPage, calls };
}

describe('historySince', () => {
  it('fetches all 250 messages missed while the gateway was off, oldest first', async () => {
    const { getPage, calls } = fakeHistory(300, 50);

    const { messages, complete } = await historySince(getPage);

    expect(complete).toBe(true);
    expect(messages.map((message) => message.id)).toEqual(Array.from({ length: 250 }, (_, at) => 51 + at));
    // The fourth call finds nothing older and ends it.
    expect(calls).toEqual([undefined, 201, 101, 51]);
  });

  it('stops at its page limit and says it left the oldest out', async () => {
    const { getPage, calls } = fakeHistory(1000, 0);

    const { messages, complete } = await historySince(getPage, 3);

    expect(complete).toBe(false);
    expect(calls).toHaveLength(3);
    expect(messages[0]?.id).toBe(701);
    expect(messages.at(-1)?.id).toBe(1000);
  });

  it('asks once when nothing new arrived', async () => {
    const { getPage, calls } = fakeHistory(40, 40);

    expect(await historySince(getPage)).toEqual({ messages: [], complete: true });
    expect(calls).toHaveLength(1);
  });
});
