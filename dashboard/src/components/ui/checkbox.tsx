'use client';

import * as CheckboxPrimitive from '@radix-ui/react-checkbox';
import { Check } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** 18 px square: empty with a muted edge, solid ink with a white tick when ticked. */
function Checkbox({ className, ...props }: ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      className={cn('flex size-[1.125rem] shrink-0 cursor-pointer items-center justify-center rounded-[2px] border border-muted bg-white text-white transition-colors duration-150 ease-out hover:border-ink data-[state=checked]:border-ink data-[state=checked]:bg-ink', className)}
      {...props}
    >
      <CheckboxPrimitive.Indicator className="flex items-center justify-center">
        <Check aria-hidden className="size-3" strokeWidth={3} />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

/** A choice that is a whole box (a picture and its name), with the tick in its corner. */
function CheckboxCard({ className, children, ...props }: ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root className={cn('relative', className)} {...props}>
      {children}
      <span aria-hidden className="absolute top-2 right-2 flex size-[1.125rem] items-center justify-center rounded-[2px] border border-edge bg-white text-ink">
        <CheckboxPrimitive.Indicator>
          <Check className="size-3.5" strokeWidth={3} />
        </CheckboxPrimitive.Indicator>
      </span>
    </CheckboxPrimitive.Root>
  );
}

export { Checkbox, CheckboxCard };
