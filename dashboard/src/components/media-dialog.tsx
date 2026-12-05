'use client';

import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';

/**
 * A full view over the page that closes with its button, Esc or a click outside, leaving you exactly
 * where you were in the list (no navigation, no new tab).
 */
export function MediaDialog({ open, onClose, label, children }: { open: boolean; onClose: () => void; label: string; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);

  // While the viewer is open the page behind it must not scroll, only the viewer itself.
  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    const previous = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => {
      root.style.overflow = previous;
    };
  }, [open]);
  return (
    <dialog
      ref={dialog}
      aria-label={label}
      onClose={onClose}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
      className="m-auto max-h-[92dvh] w-[min(64rem,94vw)] overscroll-contain border border-ink bg-white p-0 backdrop:bg-ink/70"
    >
      <div className="flex items-center gap-2 border-b border-line px-3 py-1.5">
        <span className="truncate text-[0.8125rem] font-bold">{label}</span>
        <button type="button" className="btn ml-auto size-9 p-0" aria-label="Close" onClick={onClose}>
          <X aria-hidden className="size-4" strokeWidth={1.75} />
        </button>
      </div>
      {/* overscroll-contain: reaching the end of a long image or document does not pass the scroll to the page. */}
      <div className="max-h-[calc(92dvh-3rem)] overflow-auto overscroll-contain">{children}</div>
    </dialog>
  );
}
