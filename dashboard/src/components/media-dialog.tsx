'use client';

import { X } from 'lucide-react';
import { useRef, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogTitle } from '@/components/ui/dialog';

/**
 * A full view over the page that closes with its button, Esc or a click outside, leaving you exactly
 * where you were in the list (no navigation, no new tab). The page behind is locked and focus returns
 * to what opened it.
 */
export function MediaDialog({ open, onClose, label, children }: { open: boolean; onClose: () => void; label: string; children: ReactNode }) {
  // The dialog is opened by the caller's own button, not a Radix trigger, so Radix does not know where
  // to put focus back; remember what had focus when it opened and return there.
  const returnTo = useRef<HTMLElement | null>(null);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      {/* No description: the content is an image or document, named by the title. */}
      <DialogContent
        aria-describedby={undefined}
        onOpenAutoFocus={() => {
          returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        }}
        onCloseAutoFocus={(event) => {
          if (!returnTo.current?.isConnected) return;
          event.preventDefault();
          returnTo.current.focus();
        }}
      >
        <div className="flex items-center gap-2 border-b border-line px-3 py-1.5">
          <DialogTitle>{label}</DialogTitle>
          <DialogClose asChild>
            <Button size="icon" className="ml-auto" aria-label="Close">
              <X aria-hidden className="size-4" strokeWidth={1.75} />
            </Button>
          </DialogClose>
        </div>
        {/* overscroll-contain: reaching the end of a long image or document does not pass the scroll to the page. */}
        <div className="max-h-[calc(92dvh-3rem)] overflow-auto overscroll-contain">{children}</div>
      </DialogContent>
    </Dialog>
  );
}
