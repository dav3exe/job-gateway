'use client';

import * as SwitchPrimitive from '@radix-ui/react-switch';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/**
 * shadcn/ui's Switch on Radix (role="switch": Space toggles it, screen readers say on or off), styled for
 * this dashboard (Tolu, 11 Dec 2026): on, a red track with a light grey outline (line, #D0D0D6); off, a white
 * track with a darker one (muted, #6E6E6E, which keeps 3:1 against the page). Fill and outline fade together
 * over 200 ms. The white knob has a grey outline (faint, #8A8A90) either way; ink outlines read too bold.
 * The track is 36 by 20 px; an invisible margin widens the hit area to 40 px tall. Always give it a name.
 */
function Switch({ className, ...props }: ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-muted bg-white transition-colors duration-200 ease-out outline-none after:absolute after:-inset-x-1 after:-inset-y-2.5 after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-60 data-[state=checked]:border-line data-[state=checked]:bg-red motion-reduce:transition-none",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="pointer-events-none block size-3.5 translate-x-0.5 rounded-full border border-faint bg-white transition-transform duration-200 ease-out data-[state=checked]:translate-x-[1.125rem] motion-reduce:transition-none" />
    </SwitchPrimitive.Root>
  );
}

export { Switch };
