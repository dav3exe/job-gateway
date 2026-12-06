import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** A form label: 13 px bold. Callers change the size (`text-xs`) or weight where a form needs it. */
function Label({ className, ...props }: ComponentProps<'label'>) {
  return <label className={cn('text-[0.8125rem] font-bold', className)} {...props} />;
}

export { Label };
