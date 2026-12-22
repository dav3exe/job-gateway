import type { JobOutcome } from '@/schemas/gateway.schema';

export const OUTCOME_LABELS: Record<JobOutcome, string> = {
  replied: 'They replied',
  interview: 'Interview',
  offer: 'Offer',
  not_selected: 'Not selected',
};

/** What goes before the day an answer came. An interview's says "invited", so nobody takes it for the day of the interview. */
export const OUTCOME_DATE_WORDS: Record<JobOutcome, string> = { replied: '', interview: 'invited on ', offer: 'received on ', not_selected: '' };
