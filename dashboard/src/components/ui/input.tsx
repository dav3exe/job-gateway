import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/**
 * Classes shared by Input, Textarea and the Select trigger. The focus ring is an inset outline: it is
 * drawn inside the field's own box, so a parent with `overflow: hidden` can never cut it off. With a 1 px
 * border the ring sits just inside it (3 px of ink in all), the same on every side.
 */
const fieldClasses = [
  'w-full min-h-9 rounded-[2px] border border-line bg-white px-2.5 py-1.5',
  'placeholder:text-muted placeholder:opacity-100',
  'transition-[border-color,background-color,color] duration-150 ease-out motion-reduce:transition-none',
  'hover:border-faint focus-visible:border-ink focus-visible:-outline-offset-1',
  'aria-invalid:border-red aria-invalid:hover:border-red aria-invalid:focus-visible:border-red',
].join(' ');

/** A text field. Pass `ref` and `register(...)` as usual. */
function Input({ className, ...props }: ComponentProps<'input'>) {
  return <input className={cn(fieldClasses, className)} {...props} />;
}

export { Input, fieldClasses };
