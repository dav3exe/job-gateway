'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

const REFRESH_MS = 60_000;

/**
 * Re-fetches the page's data every minute (server-rendered parts and the browser's gateway queries) while the tab is visible, and as soon as you come
 * back to the tab. It keeps the URL (selected job, filters), scroll position and anything typed in a
 * form. A hidden tab makes no requests to the gateway.
 */
export function AutoRefresh() {
  const router = useRouter();
  const client = useQueryClient();

  useEffect(() => {
    let last = Date.now();
    const refresh = () => {
      last = Date.now();
      router.refresh();
      void client.invalidateQueries();
    };
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') refresh();
    }, REFRESH_MS);
    const onVisible = () => {
      // Coming back after a while: catch up at once instead of waiting for the next tick.
      if (document.visibilityState === 'visible' && Date.now() - last > 10_000) refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [router, client]);

  return null;
}
