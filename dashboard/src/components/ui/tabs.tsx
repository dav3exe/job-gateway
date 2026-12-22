'use client';

import * as TabsPrimitive from '@radix-ui/react-tabs';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/**
 * shadcn/ui's Tabs on Radix (arrow keys move between tabs), for parts of one thing shown one at a time inside a
 * module. The chosen tab is bold over a 3 px ink rule. For filters that change the address, use TabRow.
 */
function Tabs(props: ComponentProps<typeof TabsPrimitive.Root>) {
  return <TabsPrimitive.Root {...props} />;
}

function TabsList({ className, ...props }: ComponentProps<typeof TabsPrimitive.List>) {
  return <TabsPrimitive.List className={cn('flex border-b border-line', className)} {...props} />;
}

/** Equal widths and 44 px tall on a phone; as wide as its words from 640 px. */
function TabsTrigger({ className, ...props }: ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        '-mb-px min-h-11 flex-1 cursor-pointer border-b-[3px] border-transparent px-3.5 py-1.5 text-sm font-medium text-muted sm:min-h-9 sm:flex-none',
        'transition-colors duration-200 ease-out hover:text-ink focus-visible:-outline-offset-2 motion-reduce:transition-none',
        'data-[state=active]:border-ink data-[state=active]:font-bold data-[state=active]:text-ink',
        className,
      )}
      {...props}
    />
  );
}

function TabsContent({ className, ...props }: ComponentProps<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content className={cn('pt-3', className)} {...props} />;
}

export { Tabs, TabsList, TabsTrigger, TabsContent };
