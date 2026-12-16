'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Below 768 px, where the bar is two rows (88 px), it hides on the way down. */
const PHONE = '(max-width: 47.999rem)';
/** Scroll this far in one direction before the bar moves, so small jitters do not make it flicker. */
const THRESHOLD = 8;

/**
 * The top bar, pinned to the top of the window (Tolu, 11 Dec 2026). From 768 px it always stays: it is one
 * 40 px line. On phones it slides away while you scroll down and comes back on the first scroll up, and it
 * always shows near the top of the page and whenever something in it has keyboard focus.
 */
export function StickyHeader({ className, children }: { className?: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const phone = window.matchMedia(PHONE);
    let lastY = window.scrollY;
    let frame = 0;

    const update = () => {
      frame = 0;
      const y = Math.max(0, window.scrollY);
      const header = ref.current;
      if (!phone.matches || !header) {
        setHidden(false);
        lastY = y;
        return;
      }
      const delta = y - lastY;
      if (y <= header.offsetHeight) {
        setHidden(false);
        lastY = y;
      } else if (Math.abs(delta) >= THRESHOLD) {
        // Keyboard focus inside the bar keeps it shown.
        setHidden(delta > 0 && !header.contains(document.activeElement));
        lastY = y;
      }
    };
    const onScroll = () => {
      frame ||= window.requestAnimationFrame(update);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    phone.addEventListener('change', update);
    return () => {
      window.removeEventListener('scroll', onScroll);
      phone.removeEventListener('change', update);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <header
      ref={ref}
      data-hidden={hidden || undefined}
      onFocusCapture={() => {
        setHidden(false);
      }}
      className={cn(
        'sticky top-0 z-30 transition-transform duration-200 ease-out motion-reduce:transition-none data-[hidden]:-translate-y-full',
        className,
      )}
    >
      {children}
    </header>
  );
}
