import type { ComponentProps } from 'react';
import { fieldClasses } from '@/components/ui/input';
import { cn } from '@/lib/utils';

/** A multi-line field that looks and focuses like Input. Pass `ref` and `register(...)` as usual. */
function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return <textarea className={cn(fieldClasses, className)} {...props} />;
}

export { Textarea };
