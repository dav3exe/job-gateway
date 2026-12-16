'use client';

import { useEffect } from 'react';
import { DONE_MESSAGES, type Done } from '@/lib/done-notice';

/**
 * Says what just happened (approved, sent back, undone), since the draft or row has left the list.
 * The page shows it once: `?done=` is then taken out of the address, so a reload, a bookmark or a copied
 * link does not say it again, and the next refresh clears it. Always rendered, so screen readers
 * announce the text when it appears.
 */
export function DoneLine({ done }: { done?: Done }) {
  useEffect(() => {
    if (!done) return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has('done')) return;
    url.searchParams.delete('done');
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  }, [done]);

  return (
    <p role="status" className="text-xs text-muted empty:hidden">
      {done ? DONE_MESSAGES[done] : null}
    </p>
  );
}
