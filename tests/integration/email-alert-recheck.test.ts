import { ImapFlow } from 'imapflow';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EmailAlertService, type InboxCheckStats } from '../../src/email/email-alert.service.js';
import { signInProblem } from '../../src/email/imap.js';
import { encrypt } from '../../src/lib/crypto.js';
import { GatewayEvents } from '../../src/lib/events.js';
import type { EmailAccount } from '../../src/models/email-account.model.js';
import { JobQueryService } from '../../src/services/job-query.service.js';
import { silentLogger } from '../helpers/fixtures.js';
import { TestMailServer } from '../helpers/mail-server.js';
import { createTestDb, type TestDb } from '../helpers/test-db.js';

const KEY = Buffer.alloc(32, 7);
const NO_MAIL: InboxCheckStats = { emails: 0, listed: 0, created: 0 };

/** Stands in for the IMAP read: each read waits until the test lets it finish, and is counted. */
class HeldReads extends EmailAlertService {
  reads = 0;
  private releases: (() => void)[] = [];

  protected override readInbox(): Promise<InboxCheckStats> {
    this.reads += 1;
    return new Promise((resolve) => {
      this.releases.push(() => {
        resolve(NO_MAIL);
      });
    });
  }

  /** Lets the oldest waiting read finish. */
  finishRead(): void {
    this.releases.shift()?.();
  }
}

/** Lets pending promise callbacks and database calls run. */
async function settle(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setTimeout(resolve, 5));
}

let db: TestDb;
let service: HeldReads;
let id: string;

beforeEach(async () => {
  db = createTestDb();
  service = new HeldReads(db.prisma, new JobQueryService(db.prisma, new GatewayEvents()), KEY, silentLogger);
  const account: EmailAccount = await db.prisma.emailAccount.create({
    // Synthetic values only.
    data: { address: 'tolu@example.com', host: 'imap.example.com', port: 993, password: encrypt('not-a-real-password-1', KEY), senders: 'alerts@jobs.example' },
  });
  id = account.id;
});

afterEach(async () => {
  await db.cleanup();
});

describe('EmailAlertService.checkSoon', () => {
  it('reads an inbox again when it changes while being read, once the first read finishes', async () => {
    service.checkSoon(id);
    await settle();
    expect(service.reads).toBe(1);

    // A new password saved while the first read is still running.
    service.checkSoon(id);
    service.checkSoon(id);
    await settle();
    expect(service.reads).toBe(1);

    service.finishRead();
    await settle();
    expect(service.reads).toBe(2);

    service.finishRead();
    await settle();
    expect(service.reads).toBe(2);
  });

  it('does not read again when only the regular check met a read in progress', async () => {
    service.checkSoon(id);
    await settle();
    const tick = service.checkAll();
    await settle();
    expect(service.reads).toBe(1);

    service.finishRead();
    await tick;
    await settle();
    expect(service.reads).toBe(1);
  });
});

/** The real mail library and the real read, pointed at the test mail server. */
class LocalAlerts extends EmailAlertService {
  constructor(
    private readonly port: number,
    ...rest: ConstructorParameters<typeof EmailAlertService>
  ) {
    super(...rest);
  }

  protected override async connect(): Promise<ImapFlow> {
    const client = new ImapFlow({ host: '127.0.0.1', port: this.port, secure: false, doSTARTTLS: false, auth: { user: 'owner', pass: 'not-a-real-password' }, logger: false });
    try {
      await client.connect();
    } catch (error) {
      throw new Error(signInProblem(error), { cause: error });
    }
    return client;
  }
}

describe('EmailAlertService reading an inbox', () => {
  let mail: TestMailServer;
  let alerts: LocalAlerts;
  // Synthetic alert emails only.
  const alert = (subject: string) => ({ from: 'alerts@jobs.example', name: 'Job Alerts', subject, text: `${subject}: no listings in this test.`, at: new Date() });
  const place = () => db.prisma.emailAccount.findUniqueOrThrow({ where: { id }, select: { lastUid: true, lastUidValidity: true } });

  beforeEach(async () => {
    mail = new TestMailServer();
    const port = await mail.start();
    alerts = new LocalAlerts(port, db.prisma, new JobQueryService(db.prisma, new GatewayEvents()), KEY, silentLogger);
  });

  afterEach(async () => {
    await mail.stop();
  });

  it('reads the inbox again from the look back when the mailbox was rebuilt under a new UIDVALIDITY', async () => {
    mail.add(alert('First alert'));
    mail.add(alert('Second alert'));
    expect((await alerts.checkAll()).emails).toBe(2);
    expect(await place()).toEqual({ lastUid: 2, lastUidValidity: '7' });

    // Rebuilt: the new alert has uid 1, below the stored lastUid.
    mail.rebuild();
    mail.add(alert('Alert after the rebuild'));
    expect((await alerts.checkAll()).emails).toBe(1);
    expect(await place()).toEqual({ lastUid: 1, lastUidValidity: '8' });

    expect((await alerts.checkAll()).emails).toBe(0);
  });

  it('keeps the read position of an inbox saved before UIDVALIDITY was stored', async () => {
    await db.prisma.emailAccount.update({ where: { id }, data: { lastUid: 1 } });
    mail.add(alert('Already read'));
    mail.add(alert('New alert'));

    expect((await alerts.checkAll()).emails).toBe(1);
    expect(await place()).toEqual({ lastUid: 2, lastUidValidity: '7' });
  });
});
