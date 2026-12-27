'use client';

import * as RadioGroupPrimitive from '@radix-ui/react-radio-group';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

function RadioGroup(props: ComponentProps<typeof RadioGroupPrimitive.Root>) {
  return <RadioGroupPrimitive.Root {...props} />;
}

/** 16 px circle with an ink edge; an ink dot when chosen. Arrow keys move between the options.
 * The focus ring is drawn inside the item's own box (negative offset), so an `overflow: hidden` parent can't clip it. */
function RadioGroupItem({ className, ...props }: ComponentProps<typeof RadioGroupPrimitive.Item>) {
  return (
    <RadioGroupPrimitive.Item className={cn('flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-full border border-ink bg-white focus-visible:-outline-offset-1 disabled:cursor-not-allowed disabled:opacity-60', className)} {...props}>
      <RadioGroupPrimitive.Indicator className="size-2 rounded-full bg-ink" />
    </RadioGroupPrimitive.Item>
  );
}

/** A choice that is a whole box (a picture and its name); its look says when it is chosen (data-state). */
function RadioGroupCard(props: ComponentProps<typeof RadioGroupPrimitive.Item>) {
  return <RadioGroupPrimitive.Item {...props} />;
}

export { RadioGroup, RadioGroupCard, RadioGroupItem };
