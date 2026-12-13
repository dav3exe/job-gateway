/**
 * React Query keys for gateway data, general to specific, so a mutation can invalidate a whole family.
 * Every value a request depends on is in its key. Pages add their keys here as they move to the browser.
 */
export const gatewayKeys = {
  all: ['gateway'] as const,
  health: () => [...gatewayKeys.all, 'health'] as const,
  /** Everything built from jobs: lists, decisions, drafts, counts. Job mutations invalidate this. */
  jobs: () => [...gatewayKeys.all, 'jobs'] as const,
  jobList: (params: Record<string, string | number | undefined>) => [...gatewayKeys.jobs(), 'list', params] as const,
  /** One page of the Agent page's decisions (see decisionPage there). */
  decisions: (status: string | undefined, cursor: string | undefined) => [...gatewayKeys.jobs(), 'decisions', { status, cursor }] as const,
  instructions: () => [...gatewayKeys.all, 'instructions'] as const,
};
