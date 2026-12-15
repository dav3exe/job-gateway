'use client';

import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import { createContext, useContext, useRef, useState, type ComponentProps, type PointerEvent } from 'react';
import { cn } from '@/lib/utils';

/** Space between the pointer and the hint's left edge, so the arrow pointer does not cover the text. */
const POINTER_GAP = 14;

/** One provider for the whole app: hints open after a short delay and the next one opens at once. */
function TooltipProvider({ delayDuration = 300, ...props }: ComponentProps<typeof TooltipPrimitive.Provider>) {
  return <TooltipPrimitive.Provider delayDuration={delayDuration} {...props} />;
}

/** Where the pointer was across the trigger when the hint opened, in px from the trigger's left edge. */
interface PointerPlace {
  /** Notes the pointer's place (null when it leaves); read when the hint opens. */
  remember: (x: number | null) => void;
  atOpen: number | null;
}

const PointerContext = createContext<PointerPlace | null>(null);

/**
 * Hints open just right of the pointer, below the item (Tolu, 15 Dec 2026), not centred on it: a long
 * item (a cut-off line of text) would otherwise put the hint far from where the person is looking. The place
 * is taken once, when the hint opens, so it does not follow the pointer; Radix moves it left when there is no
 * room on the right. Opened from the keyboard, it lines up with the item's start.
 */
function Tooltip({ onOpenChange, ...props }: ComponentProps<typeof TooltipPrimitive.Root>) {
  const last = useRef<number | null>(null);
  const [atOpen, setAtOpen] = useState<number | null>(null);
  return (
    <PointerContext.Provider
      value={{
        remember: (x) => {
          last.current = x;
        },
        atOpen,
      }}
    >
      <TooltipPrimitive.Root
        onOpenChange={(open) => {
          if (open) setAtOpen(last.current);
          onOpenChange?.(open);
        }}
        {...props}
      />
    </PointerContext.Provider>
  );
}

function TooltipTrigger({ onPointerMove, onPointerLeave, ...props }: ComponentProps<typeof TooltipPrimitive.Trigger>) {
  const place = useContext(PointerContext);
  return (
    <TooltipPrimitive.Trigger
      onPointerMove={(event: PointerEvent<HTMLButtonElement>) => {
        place?.remember(event.clientX - event.currentTarget.getBoundingClientRect().left);
        onPointerMove?.(event);
      }}
      onPointerLeave={(event: PointerEvent<HTMLButtonElement>) => {
        place?.remember(null);
        onPointerLeave?.(event);
      }}
      {...props}
    />
  );
}

/** White box, ink text and a 1 px ink border (so it stands off the paper background), square corners, no shadow
 * (Tolu, 15 Dec 2026). Line breaks in the text are kept. */
function TooltipContent({ className, sideOffset = 4, children, ...props }: ComponentProps<typeof TooltipPrimitive.Content>) {
  const place = useContext(PointerContext);
  const alignOffset = place?.atOpen != null ? place.atOpen + POINTER_GAP : 0;
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        side="bottom"
        align="start"
        alignOffset={alignOffset}
        sideOffset={sideOffset}
        collisionPadding={8}
        className={cn('z-50 max-w-[20rem] rounded-[2px] border border-ink bg-white px-2 py-1 text-xs leading-snug font-medium break-words whitespace-pre-line text-ink', className)}
        {...props}
      >
        {children}
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  );
}

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider };
