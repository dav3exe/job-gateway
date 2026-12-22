import { describe, expect, it } from 'vitest';
import { applicationFileName, applicationText, sentApplication, sentLine } from '@/lib/sent-application';
import { jobSchema, type Job } from '@/schemas/gateway.schema';

const capture = (over: Record<string, unknown> = {}) => ({
  id: 'c1', stage: 'before_submit', pageUrl: 'https://jobs.example.com/apply', fields: [{ label: 'Full name', value: 'Sam Rivera' }, { label: 'Website', value: '' }],
  hasScreenshot: true, draftVersion: 1, updatedAt: '2026-12-19T10:00:00.000Z', ...over,
});
const job = (draft: Record<string, unknown> | null, extracted: Record<string, unknown> = { role: 'Bookkeeper', company: 'Harbour & Finch' }): Job =>
  jobSchema.parse({
    id: 'j1', status: 'applied', note: null, extracted, duplicateOfId: null, createdBy: 'agent', kind: 'job', contact: null, sourceId: null, effectiveSendPolicy: 'send',
    draft: draft && { channel: 'email', to: 'jobs@example.com', subject: 'Bookkeeper role', text: 'Hello,\nI would like to apply.', status: 'sent', note: null, version: 1, updatedAt: null, approvedAt: null, sentAt: '2026-12-19T10:00:00.000Z', checks: [], captures: [], ...draft },
    createdAt: '2026-12-17T10:00:00.000Z', updatedAt: '2026-12-19T10:00:00.000Z', statusChangedAt: null,
    post: { messageId: null, source: 'website', platform: 'web', type: 'text', text: 'x', ocrText: null, links: [], emails: [], isForwarded: false, sentAt: '2026-12-17T10:00:00.000Z', deletedAt: null, mediaUrl: null, url: null },
  });
const sent = (of: Job) => {
  const found = sentApplication(of);
  if (!found) throw new Error('nothing sent');
  return found;
};

describe('what was sent for a job', () => {
  it('is only there once it went out', () => {
    expect(sentApplication(job(null))).toBeNull();
    for (const status of ['pending', 'approved', 'changes_requested']) expect(sentApplication(job({ status }))).toBeNull();
    expect(sentApplication(job({ text: ' ' }))).toBeNull();
  });

  it('is a message, or a form with or without a picture', () => {
    expect(sent(job({}))).toMatchObject({ form: null, hasPicture: false });
    expect(sent(job({ channel: 'form', captures: [capture()] })).hasPicture).toBe(true);
    expect(sent(job({ channel: 'form', captures: [capture({ hasScreenshot: false })] }))).toMatchObject({ hasPicture: false, form: { id: 'c1' } });
  });

  it('reads as a document', () => {
    const message = job({});
    expect(sentLine(sent(message))).toMatch(/^Sent by email to jobs@example\.com on 19 Dec 2026/);
    expect(applicationText(message, sent(message))).toMatch(/^Bookkeeper, Harbour & Finch\nSent by email .*\nSubject: Bookkeeper role\n\nHello,\nI would like to apply\.\n$/);
    const form = job({ channel: 'form', to: 'jobs.example.com', subject: null, text: 'Applying for the role.', captures: [capture()] });
    const text = applicationText(form, sent(form));
    expect(text).toContain('Form: https://jobs.example.com/apply');
    expect(text).toContain('Full name\nSam Rivera\n\nWebsite\n(left empty)');
    expect(text).toContain('Note from your agent\nApplying for the role.');
  });

  it('saves under a name every computer accepts', () => {
    expect(applicationFileName(job({}), 'application', 'txt')).toBe('Bookkeeper, Harbour & Finch, application.txt');
    expect(applicationFileName(job({}, { role: 'Driver: CDL A / B?\n"night"' }), 'application', 'png')).toBe('Driver CDL A B night, application.png');
  });
});
