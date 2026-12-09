'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';

interface ExpandableTextProps {
  children: ReactNode;
  /** Lines shown while folded. */
  lines?: number;
  className?: string;
}

/**
 * Long text folded to a few lines with "See more…" under it, and "See less" once open.
 * The button only appears when the text is actually cut off. Screen readers get the whole text either way.
 */
export function ExpandableText({ children, lines = 2, className }: ExpandableTextProps) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);

  // Measured while folded, and again when the width changes (a phone turned, a pane resized).
  useEffect(() => {
    const box = ref.current;
    if (!box || open) return;
    const measure = () => setCut(box.scrollHeight > box.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [open, children]);

  return (
    <div className={className}>
      <div
        ref={ref}
        id={id}
        className="whitespace-pre-wrap"
        style={open ? undefined : { display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: lines, overflow: 'hidden' }}
      >
        {children}
      </div>
      {cut || open ? (
        <Button
          type="button"
          variant="text"
          size="text"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((value) => !value)}
          className="mt-0.5"
        >
          {open ? 'See less' : 'See more…'}
        </Button>
      ) : null}
    </div>
  );
}
