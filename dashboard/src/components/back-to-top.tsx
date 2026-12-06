'use client';

import { ArrowUp } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';

/**
 * A "Back to top" button centred at the bottom of the screen. It fades in once you have scrolled
 * well down the page and glides back to the top (instantly with reduced motion). Afterwards focus
 * moves to the page heading, so keyboard and screen reader users start again from the top too.
 */
export function BackToTop({ headingId }: { headingId: string }) {
  const [shown, setShown] = useState(false);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      // About one and a half screens down: far enough that scrolling back by hand is a chore.
      setShown(window.scrollY > window.innerHeight * 1.5);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  const goToTop = () => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
    document.getElementById(headingId)?.focus({ preventScroll: true });
  };

  return (
    <Button
      type="button"
      onClick={goToTop}
      // Hidden from the keyboard and screen readers until it shows.
      inert={!shown}
      aria-hidden={!shown}
      className={`fixed bottom-4 left-1/2 z-20 -translate-x-1/2 border-ink bg-ink text-white transition-[opacity,translate] duration-200 ease-out hover:bg-ink hover:opacity-90 motion-reduce:transition-none ${
        shown ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-2 opacity-0'
      }`}
    >
      <ArrowUp size={16} strokeWidth={1.5} aria-hidden="true" />
      Back to top
    </Button>
  );
}
