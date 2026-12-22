import type { JobOutcome } from '@/schemas/gateway.schema';

export const OUTCOME_LABELS: Record<JobOutcome, string> = {
  replied: 'They replied',
  interview: 'Interview',
  offer: 'Offer',
  not_selected: 'Not selected',
};
