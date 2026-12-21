import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BackfillService, type BackfillOptions } from '../../src/services/backfill.service.js';
import { IngestService } from '../../src/services/ingest.service.js';
import type { HistoryAnchor } from '../../src/whatsapp/whatsapp-adapter.js';
import { normalizeMessage } from '../../src/whatsapp/normalize.js';
import { silentLogger, syntheticMessage } from '../helpers/fixtures.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const GROUP = '934ac5b5@g.us';
// waitMs is only used up when the phone has nothing older; 300 ms was too short for a busy CI runner to store a page.
const FAST: BackfillOptions = { maxPages: 10, pageSize: 2, waitMs: 2_000, pollMs: 10, pauseMs: 0 };

let db: TestDb;
let ingest: IngestService;

beforeEach(async () => {
  db = createTestDb();
  ingest = new IngestService(db.prisma, { targetGroupName: 'reerac', selfMarker: 'testing 1 2 3' }, silentLogger);
  await ingest.upsertChats([{ jid: GROUP, type: 'group', name: 'Reerac Group 5' }]);
});

afterEach(async () => {
  await db.cleanup();
});

function groupPost(id: string, secondsAgo: number) {
  const result = normalizeMessage(
    syntheticMessage({
      remoteJid: GROUP,
      participant: 'd71bc964@lid',
      id,
      timestamp: 1_764_684_000 - secondsAgo,
      message: { conversation: `post ${id}` },
    }),
  );
  if (!result.ok) throw new Error(result.reason);
  return result.event;
}

/**
 * Fake phone (synthetic): answers each request with the next older page from a fixed archive,
 * delivered through the real ingest path a moment later, like WhatsApp does.
 */
function fakePhone(archive: ReturnType<typeof groupPost>[]) {
  const requests: HistoryAnchor[] = [];
  return {
    requests,
    requestOlderMessages: (anchor: HistoryAnchor, count: number) => {
      requests.push(anchor);
      const older = archive
        .filter((event) => event.kind === 'message' && event.sentAt < anchor.sentAt)
        .sort((a, b) => (a.kind === 'message' && b.kind === 'message' ? b.sentAt.getTime() - a.sentAt.getTime() : 0))
        .slice(0, count);
      setTimeout(() => void ingest.ingest(older, 'history'), 20);
      return Promise.resolve();
    },
  };
}

describe('BackfillService', () => {
  it('synthetic: pages back through older posts until the phone has nothing older', async () => {
    await ingest.ingest([groupPost('NEWEST', 0)], 'live');
    const phone = fakePhone([groupPost('A', 100), groupPost('B', 200), groupPost('C', 300), groupPost('D', 400), groupPost('E', 500)]);
    const service = new BackfillService(db.prisma, phone, silentLogger);

    const [result] = await service.backfillRole('job_source', FAST);

    expect(result).toMatchObject({ added: 5, stoppedBecause: 'no-older-messages' });
    expect(phone.requests.map((anchor) => anchor.waMessageId)).toEqual(['NEWEST', 'B', 'D', 'E']);
    expect(phone.requests.every((anchor) => anchor.chatJid === GROUP)).toBe(true);
    expect(await db.prisma.message.count()).toBe(6);
  });

  it('synthetic: stops at the page limit', async () => {
    await ingest.ingest([groupPost('NEWEST', 0)], 'live');
    const phone = fakePhone([groupPost('A', 100), groupPost('B', 200), groupPost('C', 300), groupPost('D', 400)]);
    const service = new BackfillService(db.prisma, phone, silentLogger);

    const [result] = await service.backfillRole('job_source', { ...FAST, maxPages: 1 });

    expect(result).toMatchObject({ pages: 1, added: 2, stoppedBecause: 'page-limit' });
  });

  it('asks the phone to resend for missing media once per chat, not on every start', async () => {
    await ingest.ingest([groupPost('OLD-FLYER', 300), groupPost('NEWEST', 0)], 'live');
    // An image stored before media references were kept: no handle, so it cannot be downloaded.
    await db.prisma.message.updateMany({ where: { waMessageId: 'OLD-FLYER' }, data: { type: 'image', mediaHandle: null } });
    const phone = fakePhone([]);
    const service = new BackfillService(db.prisma, phone, silentLogger);

    expect(await service.refreshMissingMedia()).toBe(1);
    expect(phone.requests.map((anchor) => anchor.waMessageId)).toEqual(['NEWEST']);
    expect((await db.prisma.chat.findFirstOrThrow({ where: { jid: GROUP } })).mediaRefreshAt).toBeInstanceOf(Date);

    // Next start: the image is still missing its reference, but the chat was already tried.
    expect(await service.refreshMissingMedia()).toBe(0);
    expect(phone.requests).toHaveLength(1);
  });

  it('does nothing for a monitored chat with no stored messages', async () => {
    const phone = fakePhone([]);
    const service = new BackfillService(db.prisma, phone, silentLogger);

    const [result] = await service.backfillRole('job_source', FAST);

    expect(result).toMatchObject({ pages: 0, added: 0, stoppedBecause: 'empty-chat' });
    expect(phone.requests).toHaveLength(0);
  });
});
