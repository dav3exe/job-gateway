import { describe, expect, it } from 'vitest';
import { inboxCheckedAt, inboxIsOn, inboxProblem, inboxUse, waitingCompanies } from '@/lib/inboxes';
import { addEmailInboxFormSchema } from '@/schemas/email-inbox.schema';
import { emailInboxSchema, type ExpectedReply } from '@/schemas/gateway.schema';

const NOW = new Date('2026-12-22T12:00:00Z');
const inbox = (fields: Record<string, unknown> = {}) =>
  emailInboxSchema.parse({
    id: 'i1', address: 'sam@example.com', host: 'imap.example.com', port: 993, senders: ['alerts@jobs.example'], enabled: true, passwordSet: true,
    lastCheckedAt: null, lastError: null, createdAt: NOW.toISOString(), updatedAt: NOW.toISOString(), ...fields,
  });
const reply = (fields: Partial<ExpectedReply> = {}): ExpectedReply => ({ jobId: 'j1', company: 'Maple Grove Hospital', title: 'Nurse', appliedAt: '2026-12-08T10:00:00Z', appliedWith: null, search: 'every_inbox', ...fields });

describe('what an inbox does', () => {
  it('reads an inbox from a gateway that cannot check for replies', () => {
    const old = inbox();
    expect(old.checkReplies).toBeUndefined();
    expect(inboxUse(old)).toBe('Finds new jobs');
    expect(inboxIsOn(inbox({ enabled: false }))).toBe(false);
  });

  it('says what it does in words', () => {
    expect(inboxUse(inbox({ checkReplies: true }))).toBe('Finds new jobs and checks for replies');
    expect(inboxUse(inbox({ enabled: false, checkReplies: true }))).toBe('Checks for replies to applications');
    expect(inboxUse(inbox({ enabled: false, checkReplies: false }))).toBe('Not checking this inbox');
  });

  it('reports a problem only for what is switched on, and the latest good check', () => {
    expect(inboxProblem(inbox({ enabled: false, lastError: 'old', checkReplies: true, repliesError: 'no sign-in' }))).toBe('no sign-in');
    expect(inboxProblem(inbox({ enabled: false, lastError: 'old', checkReplies: false, repliesError: 'old' }))).toBeNull();
    expect(inboxCheckedAt(inbox({ lastCheckedAt: '2026-12-22T10:00:00Z', checkReplies: true, repliesCheckedAt: '2026-12-22T11:00:00Z' }))).toBe('2026-12-22T11:00:00Z');
    expect(inboxCheckedAt(inbox({ lastCheckedAt: '2026-12-22T10:00:00Z', enabled: false }))).toBeNull();
  });
});

describe('waitingCompanies', () => {
  it('puts applications to one company in one row, newest first, and counts those with no name', () => {
    const { companies, unnamed } = waitingCompanies(
      [reply(), reply({ jobId: 'j2', company: 'maple grove hospital', appliedAt: '2026-12-20T10:00:00Z', appliedWith: 'sam@example.com', search: 'applied_inbox' }), reply({ jobId: 'j3', company: 'Bright', appliedAt: '2026-12-21T10:00:00Z' }), reply({ jobId: 'j4', company: null })],
      NOW,
    );
    expect(companies.map(({ name, when }) => [name, when])).toEqual([['Bright', 'Applied 21 Dec'], ['maple grove hospital', 'Applied 20 Dec']]);
    expect(companies[1]?.where.split('\n')).toEqual(['You applied with sam@example.com', expect.stringContaining("don't know which email address") as string]);
    expect(unnamed).toBe(1);
  });

  it('says why a reply cannot be looked for', () => {
    const where = (search: ExpectedReply['search']) => waitingCompanies([reply({ appliedWith: 'sam@example.com', search })], NOW).companies[0]?.where;
    expect(where('not_checked')).toContain("doesn't check for replies yet");
    expect(where('not_added')).toContain("hasn't been added");
  });
});

describe('the add inbox form', () => {
  const values = { address: 'sam@gmail.com', password: 'made-up', use: { alerts: true, replies: false }, senders: 'a@b.example', customServer: false, host: '', port: '993' };
  const problems = (fields: object) => addEmailInboxFormSchema.safeParse({ ...values, ...fields }).error?.issues.map((issue) => issue.path.join('.')) ?? [];

  it('needs senders only to find new jobs, and at least one use', () => {
    expect(problems({})).toEqual([]);
    expect(problems({ senders: '' })).toEqual(['senders']);
    expect(problems({ senders: '', use: { alerts: false, replies: true } })).toEqual([]);
    expect(problems({ use: { alerts: false, replies: false } })).toEqual(['use']);
  });
});
