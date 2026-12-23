'use client';

import { useSearchParams } from 'next/navigation';

/**
 * What the address says after the "?", read in the browser. The signed-in pages read it here instead of on the
 * server, so a switcher only has to change the address: no page is fetched for it (see TabRow).
 */
export function useAddress(): Record<string, string> {
  return Object.fromEntries(useSearchParams());
}
