'use client';

import { useLayoutEffect, useRef, type MouseEvent } from 'react';
import { agentPageHref } from '@/lib/agent-pages';

const HREF = agentPageHref('skills');
export const skillPages = { all: HREF, mine: `${HREF}&show=mine`, category: (id: string) => `${HREF}&category=${id}` };

const nameArt = (category: string | undefined, name: string) => {
  const art = category ? document.querySelector<HTMLElement>(`[data-art="${category}"]`) : null;
  if (art) art.style.viewTransitionName = name;
};

/**
 * Opens the pages inside Skills by changing only the address, as TabRow does, so nothing is fetched. The category's
 * drawing glides between its tile and the top of its page where the browser can (view transitions), and going back
 * finds the list where it was left. `current` is what the address shows now.
 */
export function useSkillPages(current: string) {
  const shown = useRef<(() => void) | null>(null);
  const leftAt = useRef(0);
  useLayoutEffect(() => {
    shown.current?.();
    shown.current = null;
  }, [current]);

  return (event: MouseEvent<HTMLAnchorElement>, category?: string) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const href = event.currentTarget.href;
    const back = href.endsWith(skillPages.all);
    if (!back) leftAt.current = window.scrollY;
    const change = async () => {
      nameArt(category, '');
      await new Promise<void>((resolve) => {
        shown.current = resolve;
        // A second press may lead to the page already shown: never hold the screen for it.
        setTimeout(resolve, 500);
        window.history.pushState(null, '', href);
      });
      window.scrollTo({ top: back ? leftAt.current : 0, behavior: 'instant' });
      nameArt(category, 'skill-art');
    };
    if (!('startViewTransition' in document) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      void change().then(() => nameArt(category, ''));
      return;
    }
    nameArt(category, 'skill-art');
    const glide = document.startViewTransition(change);
    // Another press during the glide skips it, which is fine.
    glide.ready.catch(() => undefined);
    void glide.finished.finally(() => nameArt(category, ''));
  };
}
