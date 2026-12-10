'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/** The section ids older links use (/sources#job-sites), and the tab each now lives on. */
const TAB_OF_HASH: Record<string, string> = { chats: 'chats', 'job-sites': 'sites', 'alert-inboxes': 'inboxes' };

/**
 * The tabs live in the address (?tab=sites), which the server reads. A link from before the tabs
 * (/sources#job-sites, as Messages and bookmarks still use) names only a section, which the server
 * never sees, so this moves it to its tab, keeping the #section so the page still scrolls there: on
 * load, and again when such a link is followed while the page is already open (only the hash changes).
 */
export function TabFromHash({ hasTab }: { hasTab: boolean }) {
  const router = useRouter();
  useEffect(() => {
    const toTab = (explicitTab: boolean) => {
      if (explicitTab) return;
      const tab = TAB_OF_HASH[window.location.hash.slice(1)];
      if (!tab || tab === 'chats') return;
      const url = new URL(window.location.href);
      url.searchParams.set('tab', tab);
      router.replace(`${url.pathname}${url.search}${url.hash}`, { scroll: false });
    };
    toTab(hasTab);
    // A legacy #section followed later wins over the tab in the address: it names where to go.
    const onHashChange = () => {
      toTab(false);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
    };
  }, [hasTab, router]);
  return null;
}
