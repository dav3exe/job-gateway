'use client';

import { useEffect } from 'react';

/**
 * Below the desktop layout the selected job renders under the list, off-screen. When a job is picked
 * there, bring its module into view so the tap visibly does something. Desktop is left alone.
 */
export function RevealOnSmallScreens({ targetId, selectionKey }: { targetId: string; selectionKey: string }) {
  useEffect(() => {
    if (!window.matchMedia('(max-width: 63.99rem)').matches) return;
    const target = document.getElementById(targetId);
    if (!target) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  }, [targetId, selectionKey]);
  return null;
}
