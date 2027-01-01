'use client';

import { useId, useState } from 'react';
import { Reveal } from '@/components/reveal';
import { Button } from '@/components/ui/button';

/** A hint in one short line; the rest opens under it when asked for. */
export function ReadMore({ lead, children }: { lead: string; children: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <>
      {open ? `${lead}.` : `${lead}…`}{' '}
      <Button
        type="button"
        variant="text"
        size="text"
        className="min-h-6 align-baseline"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          setOpen(!open);
        }}
      >
        {open ? 'Show less' : 'Read more'}
      </Button>
      <Reveal open={open} id={id}>{children}</Reveal>
    </>
  );
}
