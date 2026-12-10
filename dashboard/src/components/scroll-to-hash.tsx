'use client';

import { useEffect } from 'react';

/** Opens any folded section holding the target, then glides to it (instantly under reduced motion). */
function reveal(id: string): void {
  const target = document.getElementById(id);
  if (!target) return;
  for (let node: HTMLElement | null = target; node; node = node.parentElement) {
    if (node instanceof HTMLDetailsElement) node.open = true;
  }
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  target.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
}

/**
 * Scrolls to the element named in the address (#id). Pages here stream in behind a loading screen, so the
 * browser's own jump to the anchor happens before the element exists; this runs once the content has
 * rendered, and again whenever `changeKey` changes (another page of a list). A target inside a folded
 * section (<details>) opens it first.
 *
 * With `id`, only that target counts (Sources: the first unwatched chat). Without it, whatever the address
 * names, including later #links on the same page (the Gateway page's setup steps and folded sections).
 */
export function ScrollToHash({ id, changeKey = '', always = false }: { id?: string; changeKey?: string; always?: boolean }) {
  useEffect(() => {
    // `always` (with `id`): the target is named some other way (Messages' ?message=), so no #id is needed.
    if (always && id !== undefined) {
      reveal(id);
      return;
    }
    const go = () => {
      let hash: string;
      try {
        hash = decodeURIComponent(window.location.hash.slice(1));
      } catch {
        // A malformed fragment (#%) names nothing on the page.
        return;
      }
      if (!hash || (id !== undefined && hash !== id)) return;
      reveal(hash);
    };
    go();
    if (id !== undefined) return;
    window.addEventListener('hashchange', go);
    return () => {
      window.removeEventListener('hashchange', go);
    };
  }, [id, changeKey, always]);
  return null;
}
