'use client';

import { Analytics, type BeforeSendEvent } from '@vercel/analytics/next';

/**
 * Vercel Web Analytics: visitor and page view counts, without cookies. Only the page path is sent: the query
 * string (search words, filters, pairing codes) and the hash are removed first.
 */
function pathOnly(event: BeforeSendEvent): BeforeSendEvent {
  const url = new URL(event.url);
  return { ...event, url: `${url.origin}${url.pathname}` };
}

export function WebAnalytics() {
  return <Analytics beforeSend={pathOnly} />;
}
