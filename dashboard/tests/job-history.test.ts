import { describe, expect, it } from 'vitest';
import { answerHint, dateValue, historySteps, momentOf, outcomesFor, takesOutcome } from '@/lib/job-history';
import { jobSchema, type Job, type JobEvent } from '@/schemas/gateway.schema';

const NOW = new Date(2026, 11, 22, 9, 0);
const job = (over: Record<string, unknown> = {}, post: Record<string, unknown> = {}): Job =>
  jobSchema.parse({
    id: 'j1', status: 'applied', note: null, extracted: null, duplicateOfId: null, createdBy: 'gateway', kind: 'job', contact: null, sourceId: null,
    effectiveSendPolicy: 'draft', draft: null, createdAt: '2026-12-05T10:00:00.000Z', updatedAt: '2026-12-08T10:00:00.000Z',
    statusChangedAt: new Date(2026, 11, 8, 20, 0).toISOString(), outcome: null, outcomeAt: null, ...over,
    post: {
      messageId: 'm1', source: 'job_source', chatName: 'Toronto nursing jobs', platform: 'whatsapp', type: 'text', text: 'x', ocrText: null, links: [], emails: [],
      isForwarded: false, sentAt: '2026-12-05T10:00:00.000Z', deletedAt: null, mediaUrl: null, url: null, ...post,
    },
  });
const event = (over: Partial<JobEvent>): JobEvent => ({ type: 'status', from: null, to: null, by: 'owner', at: '2026-12-08T10:00:00.000Z', backfilled: false, ...over });

describe('asking how an application went', () => {
  it('is only for jobs applied to, on a gateway that keeps answers', () => {
    expect(takesOutcome(job())).toBe(true);
    expect(takesOutcome(job({ status: 'shortlisted' }))).toBe(false);
    expect(takesOutcome(job({ outcome: undefined }))).toBe(false);
  });

  it('counts days by the calendar and says what to do next', () => {
    expect(answerHint(job(), NOW)).toBe('You applied on 8 Dec, 14 days ago. If they got in touch, choose what they told you.');
    expect(answerHint(job({ statusChangedAt: new Date(2026, 11, 21, 23, 0).toISOString() }), NOW)).toContain('You applied on 21 Dec, 1 day ago.');
    expect(answerHint(job({ statusChangedAt: NOW.toISOString(), outcome: 'interview' }), NOW)).toBe('You applied today. Update your answer if you hear more.');
    expect(answerHint(job({ statusChangedAt: null }), NOW)).toBe('If they got in touch, choose what they told you.');
  });

  it('leaves a lead’s reply to its status', () => {
    expect(outcomesFor('opportunity')).toEqual(['interview', 'offer', 'not_selected']);
    expect(outcomesFor('job')).toHaveLength(4);
  });
});

describe('the day the owner heard', () => {
  it('is now for today and noon for an earlier day', () => {
    expect(momentOf('2026-12-22', NOW)).toBe(NOW.toISOString());
    expect(momentOf('2026-12-18', NOW)).toBe(new Date(2026, 11, 18, 12).toISOString());
    expect(dateValue(new Date(momentOf('2026-12-18', NOW) ?? ''))).toBe('2026-12-18');
  });

  it.each(['', '2026-12-23', '2026-02-31', '0002-12-18', '18/12/2026'])('refuses %j', (value) => {
    expect(momentOf(value, NOW)).toBeNull();
  });
});

describe('the history in words', () => {
  const words = (of: Job, events: JobEvent[]) => historySteps(of, events).map(({ what, detail }) => [what, detail]);

  it('says what each step was and who did it', () => {
    expect(
      words(job(), [
        event({ type: 'found', to: 'new', by: 'gateway' }),
        event({ to: 'shortlisted', by: 'agent' }),
        event({ to: 'applied' }),
        event({ type: 'outcome', to: 'not_selected' }),
        event({ type: 'outcome', from: 'not_selected' }),
        event({ to: 'new', by: null }),
      ]),
    ).toEqual([
      ['Found in Toronto nursing jobs', 'WhatsApp'],
      ['Shortlisted', 'Added by your agent'],
      ['Applied', 'Added by you'],
      ['Not selected', 'Added by you'],
      ['Removed the answer "Not selected"', 'Added by you'],
      ['Put back to New', ''],
    ]);
  });

  it('says where a job without a chat was found', () => {
    const found = [event({ type: 'found', to: 'new' })];
    expect(words(job({ createdBy: 'agent' }, { platform: 'web', chatName: 'jobs.example.com', source: 'website' }), found)).toEqual([['Found on jobs.example.com', 'Your agent found it']]);
    expect(words(job({}, { platform: 'email', chatName: 'linkedin.com', source: 'website' }), found)).toEqual([['Found in your job alert emails', 'linkedin.com']]);
    expect(words(job({}, { source: 'self', isForwarded: true }), found)).toEqual([['Forwarded by you', 'WhatsApp']]);
  });
});
