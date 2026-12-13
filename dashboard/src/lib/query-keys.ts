/**
 * React Query keys for gateway data, general to specific, so a mutation can invalidate a whole family.
 * Every value a request depends on is in its key. Pages add their keys here as they move to the browser.
 */
export const gatewayKeys = {
  all: ['gateway'] as const,
  health: () => [...gatewayKeys.all, 'health'] as const,
};
