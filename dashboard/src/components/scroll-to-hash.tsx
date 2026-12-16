'use client';

import { useEffect } from 'react';

/** Opens any folded section holding the target, then glides to it (instantly under reduced motion). */
function reveal(id: string): void {
  const target = document.getElementById(id);
  // The skip link's target (<main>) is not a section: the browser's own jump already put focus there.
  if (!target || target.tagName === 'MAIN') return;
  for (let node: HTMLElement | null = target; node; node = node.parentElement) {
    if (node instanceof HTMLDetailsElement) node.open = true;
  }
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  target.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
  // A target that holds the box the link is about (the instructions editor) takes the cursor there too.
  target.querySelector<HTMLElement>('[data-hash-focus]:not([hidden])')?.focus({ preventScroll: true });
  flashTitle(target);
}

/**
 * The title of the section a link led to fades to red and back to ink, once, so the owner sees where
 * they landed (Tolu, 10 Dec 2026). The section is the module holding the target, or the target itself.
 */
function flashTitle(target: HTMLElement): void {
  // Reduced motion: the section still opens, scrolls into view and takes the cursor, but nothing flashes.
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const head = target.closest('.module')?.querySelector<HTMLElement>('.module-head');
  if (!head) return;
  head.classList.remove('is-arrived');
  // Restart the animation when the same section is reached twice in a row.
  void head.offsetWidth;
  head.classList.add('is-arrived');
  head.addEventListener('animationend', () => head.classList.remove('is-arrived'), { once: true });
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
    // A link to a place on the page already open: the browser (a plain <a href="#...">) or the router (a
    // <Link>, which also skips hashchange) would jump there at once. Taken over here instead, so the page
    // glides to the place (Tolu, 10 Dec 2026). A link that also changes the query (?for=) is a real
    // navigation and stays the router's; the place is revealed once it lands.
    let last = { hash: '', at: 0 };
    // The router navigation a link started, watched until it lands (however long that takes).
    let waiting: number | undefined;
    const stopWaiting = () => {
      window.clearTimeout(waiting);
      waiting = undefined;
    };
    const goOnce = () => {
      const hash = window.location.hash;
      if (hash === last.hash && Date.now() - last.at < 400) return;
      last = { hash, at: Date.now() };
      go();
    };
    const onClick = (event: MouseEvent) => {
      // Not defaultPrevented: <Link> always prevents the browser's own navigation to do its own.
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
      // The skip link keeps the browser's own jump, which moves keyboard focus to <main>.
      if (!(link instanceof HTMLAnchorElement) || link.target === '_blank' || link.hasAttribute('download') || link.classList.contains('skip-link')) return;
      const url = new URL(link.href, window.location.href);
      if (!url.hash || url.origin !== window.location.origin || url.pathname !== window.location.pathname) return;
      stopWaiting();
      if (url.search !== window.location.search) {
        // The router's navigation (pushState fires no event): reveal once the address has moved there,
        // however long the page takes. Stops when it lands, when the owner goes to another page, or when
        // another link is clicked.
        const whenThere = () => {
          waiting = undefined;
          if (window.location.search === url.search && window.location.hash === url.hash) goOnce();
          else if (window.location.pathname === url.pathname) waiting = window.setTimeout(whenThere, 100);
        };
        waiting = window.setTimeout(whenThere, 50);
        return;
      }
      // Captured before React sees it, so neither the router nor the browser jumps first.
      event.preventDefault();
      event.stopPropagation();
      if (url.hash !== window.location.hash) window.history.pushState(window.history.state, '', url.href);
      last = { hash: url.hash, at: Date.now() };
      go();
    };
    window.addEventListener('hashchange', goOnce);
    document.addEventListener('click', onClick, { capture: true });
    return () => {
      stopWaiting();
      window.removeEventListener('hashchange', goOnce);
      document.removeEventListener('click', onClick, { capture: true });
    };
  }, [id, changeKey, always]);
  return null;
}
