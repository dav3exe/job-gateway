'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { agentPageHref, VIEW_OF_SECTION, type AgentView } from '@/lib/agent-pages';

/**
 * A link that names only a section (/agent#notifications) opens the page that section is on. The server never sees
 * the #section, so this does it: on load, and again when such a link is followed while the page is open.
 */
export function ViewFromHash({ view, views }: { view: AgentView; views: AgentView[] }) {
  const router = useRouter();
  const open = views.join(' ');
  useEffect(() => {
    const go = () => {
      const wanted = VIEW_OF_SECTION[window.location.hash.slice(1)];
      if (wanted && wanted !== view && open.split(' ').includes(wanted)) router.replace(`${agentPageHref(wanted)}${window.location.hash}`, { scroll: false });
    };
    go();
    window.addEventListener('hashchange', go);
    return () => {
      window.removeEventListener('hashchange', go);
    };
  }, [view, open, router]);
  return null;
}
