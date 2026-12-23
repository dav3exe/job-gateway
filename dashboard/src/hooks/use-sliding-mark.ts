'use client';

import { useLayoutEffect, useRef } from 'react';

/**
 * Tells a row of tabs where its current tab (aria-current="page") is, so one mark can slide between them
 * (globals.css, [data-placed]). The first placing does not move: only a change of tab does. Without a script the
 * current tab draws its own mark.
 */
export function useSlidingMark<T extends HTMLElement>(current: string) {
  const row = useRef<T>(null);
  useLayoutEffect(() => {
    const element = row.current;
    if (!element) return;
    const place = () => {
      const tab = element.querySelector<HTMLElement>('[aria-current="page"]');
      if (!tab) {
        delete element.dataset.placed;
        return;
      }
      const sizes = { x: `${String(tab.offsetLeft)}px`, y: `${String(tab.offsetTop)}px`, w: String(tab.offsetWidth), h: String(tab.offsetHeight) };
      for (const [name, value] of Object.entries(sizes)) element.style.setProperty(`--mark-${name}`, value);
      element.dataset.placed ??= 'still';
    };
    if (element.dataset.placed) element.dataset.placed = 'moving';
    place();
    // A window made narrower, a count that grew: the mark follows without sliding there.
    const observer = new ResizeObserver(() => {
      place();
    });
    observer.observe(element);
    for (const tab of element.children) observer.observe(tab);
    return () => {
      observer.disconnect();
    };
  }, [current]);
  return row;
}
