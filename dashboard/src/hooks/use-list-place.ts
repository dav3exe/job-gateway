'use client';

import { useLayoutEffect, useRef } from 'react';

/** Where the list and what is opened from it are two views instead of side by side (Tailwind's max-lg). */
const NARROW = '(max-width: 63.99rem)';

/**
 * On phones and tablets a list and the thing opened from it take turns on the screen. Opening one starts at its top,
 * and going back finds the list where it was left. `open` is what is open now; nothing while the list shows.
 */
export function useListPlace(open: string | undefined): void {
  const place = useRef(0);
  const before = useRef(open);
  useLayoutEffect(() => {
    if (before.current !== open) {
      before.current = open;
      if (window.matchMedia(NARROW).matches) window.scrollTo({ top: open === undefined ? place.current : 0, behavior: 'instant' });
    }
    if (open !== undefined) return;
    const note = () => {
      place.current = window.scrollY;
    };
    window.addEventListener('scroll', note, { passive: true });
    return () => {
      window.removeEventListener('scroll', note);
    };
  }, [open]);
}
