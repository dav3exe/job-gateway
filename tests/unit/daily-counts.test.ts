import { describe, expect, it } from 'vitest';
import type { JobSummary } from '../../src/services/job-query.service.js';
import { DailyCountsService } from '../../src/services/daily-counts.service.js';
import { silentLogger } from '../helpers/fixtures.js';

const HOUR = 60 * 60_000;
const LINK = { token: 'token', gatewayId: 'gw_00000000-0000-4000-8000-000000000000' };
const SINCE = '2027-01-01T17:00:00.000Z';

function setup(options: { on?: boolean; status?: number; linked?: boolean } = {}) {
  const sent: unknown[] = [];
  const counted: Date[] = [];
  const clock = { now: Date.parse('2027-01-02T09:00:00Z') };
  const service = new DailyCountsService(
    {
      summary: (kind, since) => {
        counted.push(since);
        return Promise.resolve({ drafts: { pending: kind ? 1 : 2, approved: 0 }, since: { at: since.toISOString(), created: kind ? 6 : 9, decided: { shortlisted: 0, applied: 3, skipped: 0 } } } as JobSummary);
      },
    },
    silentLogger,
    {
      websiteUrl: 'https://app.example.com',
      link: () => (options.linked === false ? null : LINK),
      now: () => clock.now,
      fetch: (_url, init) => {
        sent.push(JSON.parse(init?.body as string));
        return Promise.resolve(Response.json({ data: { on: options.on ?? true, since: SINCE } }, { status: options.status ?? 200 }));
      },
    },
  );
  return { service, sent, counted, clock };
}

describe('the numbers for the daily email', () => {
  it('are three counts since the last email, and nothing else', async () => {
    const { service, sent, counted } = setup();
    await service.tick();
    expect(sent).toEqual([{}, { since: SINCE, found: 6, waiting: 2, applied: 3 }]);
    expect(counted[0]?.toISOString()).toBe(SINCE);
  });

  it('stay here while the owner has the email off, or the gateway is not linked', async () => {
    const off = setup({ on: false });
    await off.service.tick();
    expect(off.sent).toEqual([{}]);
    const unlinked = setup({ linked: false });
    await unlinked.service.tick();
    expect(unlinked.sent).toEqual([]);
  });

  it('go again in the hour before the emails, and not in between', async () => {
    const { service, sent, clock } = setup();
    await service.tick();
    clock.now += 5 * HOUR;
    await service.tick();
    expect(sent).toHaveLength(2);
    clock.now = Date.parse('2027-01-02T16:05:00Z');
    await service.tick();
    await service.tick();
    expect(sent).toHaveLength(4);
  });

  it('wait for the next time when the website does not take them, and are tried again soon when it is down', async () => {
    const older = setup({ status: 404 });
    await older.service.tick();
    await older.service.tick();
    expect(older.sent).toHaveLength(1);
    const down = setup({ status: 503 });
    await down.service.tick();
    await down.service.tick();
    expect(down.sent).toHaveLength(2);
  });
});
