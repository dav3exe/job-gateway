'use client';

import { useEffect } from 'react';

/**
 * Scrolls to the element with this id when the address ends in #id. Pages here stream in behind a
 * loading screen, so the browser's own jump to the anchor happens before the element exists; this
 * runs once the content has rendered, and again whenever `changeKey` changes (another page of a list).
 * The scroll glides from where you were, unless you asked your system for reduced motion.
 */
export function ScrollToHash({ id, changeKey }: { id: string; changeKey: string }) {
  useEffect(() => {
    if (window.location.hash !== `#${id}`) return;
    const target = document.getElementById(id);
    if (!target) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
  }, [id, changeKey]);
  return null;
}
