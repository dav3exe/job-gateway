import type { Draft, DraftCapture, Job } from '@/schemas/gateway.schema';
import { formatFull } from './format';
import { jobCompany, jobTitle } from './job-view';

/** How each kind of message went out, as in "Sent by email". */
const SENT_BY: Record<string, string> = {
  email: 'by email',
  x: 'on X',
  linkedin: 'on LinkedIn',
  telegram: 'on Telegram',
  whatsapp: 'on WhatsApp',
  form: 'through the form on their website',
};

export interface SentApplication {
  draft: Draft;
  /** The form as it was filled in and sent; only for applications made on a website. */
  form: DraftCapture | null;
  /** The page the website showed afterwards, if the agent kept it. */
  confirmation: DraftCapture | null;
  /** There is a picture to look at, not only words. */
  hasPicture: boolean;
}

/** What went out for this job, or null when nothing was recorded (the owner applied by hand, or it is still a draft). */
export function sentApplication(job: Job): SentApplication | null {
  const draft = job.draft;
  if (draft?.status !== 'sent') return null;
  const form = draft.captures.find((capture) => capture.stage === 'before_submit') ?? null;
  const confirmation = draft.captures.find((capture) => capture.stage === 'after_submit') ?? null;
  if (!draft.text?.trim() && !form && !confirmation) return null;
  return { draft, form, confirmation, hasPicture: Boolean(form?.hasScreenshot || confirmation?.hasScreenshot) };
}

/** "Sent by email to jobs@example.com on 19 Dec 2026, 10:00". */
export function sentLine({ draft }: SentApplication): string {
  const by = SENT_BY[draft.channel ?? ''];
  return ['Sent', by, draft.to && draft.channel !== 'form' ? `to ${draft.to}` : null, draft.sentAt ? `on ${formatFull(draft.sentAt)}` : null].filter(Boolean).join(' ');
}

/** The application as a plain text document, for reading elsewhere. */
export function applicationText(job: Job, sent: SentApplication): string {
  const { draft, form } = sent;
  const company = jobCompany(job);
  const lines = [company ? `${jobTitle(job)}, ${company}` : jobTitle(job), sentLine(sent)];
  if (form) lines.push(`Form: ${form.pageUrl}`);
  if (draft.subject) lines.push(`Subject: ${draft.subject}`);
  const parts = [lines.join('\n')];
  if (form && form.fields.length > 0) parts.push(form.fields.map((field) => `${field.label}\n${field.value || '(left empty)'}`).join('\n\n'));
  if (draft.text?.trim()) parts.push(form ? `Note from your agent\n${draft.text.trim()}` : draft.text.trim());
  return `${parts.join('\n\n')}\n`;
}

/** A file name any computer accepts: "Bookkeeper, Harbour & Finch, application.txt". */
export function applicationFileName(job: Job, what: string, extension: string): string {
  const name = [jobTitle(job), jobCompany(job)].filter(Boolean).join(', ');
  const safe = name.replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80).trim();
  return `${safe || 'Job'}, ${what}.${extension}`;
}
