'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/** The section ids older links use (/sources#job-sites), and the tab each now lives on. */
const TAB_OF_HASH: Record<string, string> = { chats: 'chats', 'job-sites': 'sites', 'alert-inboxes': 'inboxes' };

/**
 * The tabs live in the address (?tab=sites), which the server reads. A link from before the tabs
 * (/sources#job-sites, as Messages and bookmarks still use) names only a section, which the server
 * never sees, so this moves it to its tab once, keeping the #section so the page still scrolls there.
 */
export function TabFromHash({ hasTab }: { hasTab: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (hasTab) return;
    const hash = window.location.hash.slice(1);
    const tab = TAB_OF_HASH[hash];
    if (!tab || tab === 'chats') return;
    const url = new URL(window.location.href);
    url.searchParams.set('tab', tab);
    router.replace(`${url.pathname}${url.search}${url.hash}`, { scroll: false });
  }, [hasTab, router]);
  return null;
}
