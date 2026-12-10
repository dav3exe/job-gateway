'use client';

import { Plus, X } from 'lucide-react';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';

interface AddSourcePanelProps {
  /** The panel's id: a link to it (/sources?tab=sites#add-site, the setup checklist) opens the form. */
  id: string;
  /** The button's words when the form is closed ("Add a website"). */
  label: string;
  /** Open from the start, for example while there is nothing on the list yet; opens again whenever it turns true (the last one removed). */
  defaultOpen?: boolean;
  /** A line at the left of the button row (the sweep summary). */
  summary?: ReactNode;
  children: ReactNode;
}

/**
 * The add form of a source tab, kept closed behind its button so the list comes first (the mockup's
 * layout). The button says whether the form is open (aria-expanded) and the form keeps what was typed
 * while it is closed, so closing it by mistake loses nothing.
 */
export function AddSourcePanel({ id, label, defaultOpen = false, summary, children }: AddSourcePanelProps) {
  const [open, setOpen] = useState(defaultOpen);
  const formId = useId();

  // The list became empty (its last item removed): open the form again, set while rendering as React
  // advises for state that follows a prop. Hidden, not removed, so any text already typed in it stays.
  const [openByDefault, setOpenByDefault] = useState(defaultOpen);
  if (defaultOpen !== openByDefault) {
    setOpenByDefault(defaultOpen);
    if (defaultOpen) setOpen(true);
  }

  // A link that names the panel opens it (the page then scrolls to it with ScrollToHash).
  useEffect(() => {
    const opened = () => {
      if (window.location.hash === `#${id}`) setOpen(true);
    };
    opened();
    window.addEventListener('hashchange', opened);
    return () => {
      window.removeEventListener('hashchange', opened);
    };
  }, [id]);

  return (
    <div id={id} className="scroll-mt-4 border-b border-line-soft">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
        <div className="min-w-0">{summary}</div>
        <Button
          type="button"
          aria-expanded={open}
          aria-controls={formId}
          onClick={() => {
            setOpen((value) => !value);
          }}
        >
          {open ? <X aria-hidden className="size-4" strokeWidth={1.5} /> : <Plus aria-hidden className="size-4" strokeWidth={1.5} />}
          {open ? 'Close the form' : label}
        </Button>
      </div>
      {/* Hidden, not removed, so a half-filled form keeps its text. */}
      <div id={formId} hidden={!open} className="@container border-t border-line-soft bg-ground px-1 pb-1">
        {children}
      </div>
    </div>
  );
}
