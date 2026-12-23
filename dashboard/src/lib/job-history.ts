import { statusLabel } from '@/components/status-badge';
import type { Job, JobEvent, JobOutcome, JobStatus } from '@/schemas/gateway.schema';
import { OUTCOME_LABELS } from './job-outcomes';
import { originLabel } from './job-view';

/** The answers a job can get. A lead's reply is its status ("They replied" is among its buttons), so it is not one here. */
export function outcomesFor(kind: Job['kind']): JobOutcome[] {
  return kind === 'opportunity' ? ['interview', 'offer', 'not_selected'] : ['replied', 'interview', 'offer', 'not_selected'];
}

/** An answer can be recorded once the owner applied or wrote to them, on a gateway that keeps outcomes. */
export const takesOutcome = (job: Job): boolean => job.outcome !== undefined && ['applied', 'contacted', 'replied'].includes(job.status);

/** Whole days between two moments, by the calendar on this computer: yesterday evening is 1 day ago this morning. */
function daysBetween(from: Date, to: Date): number {
  const day = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((day(to) - day(from)) / 86_400_000);
}

const dayMonth = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const dayMonthYear = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** "8 Dec", or with the year when it is not this one. */
export function shortDay(iso: string, now = new Date()): string {
  const date = new Date(iso);
  return (date.getFullYear() === now.getFullYear() ? dayMonth : dayMonthYear).format(date);
}

/** "You applied on 8 Dec, 14 days ago. If they got in touch, choose what they told you." */
export function answerHint(job: Job, now = new Date()): string {
  const next = job.outcome ? 'Update your answer if you hear more.' : job.status === 'replied' ? "If there's more news, choose it here." : 'If they got in touch, choose what they told you.';
  if (!job.statusChangedAt) return next;
  const days = daysBetween(new Date(job.statusChangedAt), now);
  const ago = days <= 0 ? 'today' : `on ${shortDay(job.statusChangedAt, now)}, ${days === 1 ? '1 day' : `${String(days)} days`} ago`;
  const did = job.status === 'contacted' ? 'You contacted them' : job.status === 'replied' ? 'They replied' : 'You applied';
  return `${did} ${ago}. ${next}`;
}

/** A date field's value (YYYY-MM-DD) for a moment, by the calendar on this computer. */
export function dateValue(date: Date): string {
  return [String(date.getFullYear()).padStart(4, '0'), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

/** The moment to record for a day picked in a date field: now for today, else noon that day. Null when it is no past day. */
export function momentOf(value: string, now = new Date()): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  if (value === dateValue(now)) return now.toISOString();
  const noon = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);
  return dateValue(noon) === value && noon.getFullYear() >= 2000 && noon < now ? noon.toISOString() : null;
}

export interface HistoryStep {
  what: string;
  /** Who did it, or for a found job where from; empty when nobody knows. */
  detail: string;
  at: string;
}

const BY: Record<string, string> = { owner: 'Added by you', agent: 'Added by your agent', gateway: 'Added by Job Gateway' };

function foundStep(job: Job): Omit<HistoryStep, 'at'> {
  const { platform, source, chatName, isForwarded } = job.post;
  const agentFound = job.createdBy === 'agent' ? 'Your agent found it' : job.createdBy === 'owner' ? 'Added by you' : null;
  if (platform === 'email') return { what: 'Found in your job alert emails', detail: chatName ?? '' };
  if (platform === 'web') return { what: chatName ? `Found on ${chatName}` : 'Found on a website', detail: agentFound ?? '' };
  const app = platform === 'telegram' ? 'Telegram' : 'WhatsApp';
  if (source === 'self') return { what: originLabel({ role: source, chatName, isForwarded }), detail: app };
  return { what: chatName ? `Found in ${chatName}` : `Found in a ${app} chat`, detail: agentFound ? `${app}. ${agentFound}` : app };
}

/** A job's steps in words, oldest first. */
export function historySteps(job: Job, events: JobEvent[]): HistoryStep[] {
  return events.map((event) => {
    if (event.type === 'found') return { ...foundStep(job), at: event.at };
    const { email } = event;
    const detail = email ? `Your agent found this in an email from ${email.from ?? 'the company'}${email.subject ? `: “${email.subject}”` : ''}` : event.fromEmail ? 'Your agent found this in an email' : event.by ? (BY[event.by] ?? '') : '';
    if (event.type === 'outcome') {
      const label = (value: string | null) => (value && value in OUTCOME_LABELS ? OUTCOME_LABELS[value as JobOutcome] : 'Answer');
      return { what: event.to === null ? `Removed the answer "${label(event.from)}"` : label(event.to), detail, at: event.at };
    }
    const what = event.to === 'new' ? 'Put back to New' : event.to ? statusLabel(event.to as JobStatus, job.kind) : 'Changed';
    return { what, detail, at: event.at };
  });
}
