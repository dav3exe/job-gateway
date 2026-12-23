'use client';

import * as DialogPrimitive from '@radix-ui/react-dialog';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

function Dialog(props: ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root {...props} />;
}

function DialogTrigger(props: ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger {...props} />;
}

function DialogClose(props: ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close {...props} />;
}

function DialogTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title className={cn('truncate text-[0.9375rem] font-bold', className)} {...props} />;
}

/** The dimmed layer and the centred box together; the page behind is locked while it is open. */
function DialogContent({ className, children, ...props }: ComponentProps<typeof DialogPrimitive.Content>) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="dialog-shade fixed inset-0 z-50 bg-ink/55" />
      <DialogPrimitive.Content
        className={cn('dialog fixed top-1/2 left-1/2 z-50 max-h-[92dvh] w-[min(64rem,94vw)] -translate-x-1/2 -translate-y-1/2 overscroll-contain bg-white p-0 shadow-[0_24px_64px_-16px_rgb(17_17_17/0.45)] outline-none', className)}
        {...props}
      >
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export { Dialog, DialogTrigger, DialogClose, DialogTitle, DialogContent };
