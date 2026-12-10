import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/**
 * The dashboard's one button: ink outline on white, paper on hover. `primary` is the red one (one per view).
 * `aria-pressed="true"` turns any variant solid ink, which is how the decision buttons show the current status.
 */
const buttonVariants = cva(
  [
    'inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-[2px] border border-ink text-[0.8125rem] font-bold',
    'transition-[background-color,border-color,color] duration-150 ease-out motion-reduce:transition-none',
    'disabled:cursor-progress disabled:opacity-60',
    'aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-white aria-pressed:hover:border-ink aria-pressed:hover:bg-ink',
  ],
  {
    variants: {
      variant: {
        default: 'bg-white text-ink hover:bg-paper',
        primary: 'border-red bg-red text-white hover:border-red-deep hover:bg-red-deep',
        /** No border or fill until hovered (paper): for an icon-only helper beside other buttons, such as the polish wand. */
        ghost: 'border-transparent bg-transparent text-ink hover:bg-paper',
        /** Underlined words with no box, for a small inline control such as "See more…". Use with `size="text"`. */
        text: 'border-0 bg-transparent font-medium text-ink underline underline-offset-2',
        /** A row in a small menu (a job site's More menu): icon and words at the left, paper on hover. Use with `size="menu"`. */
        menu: 'w-full items-start justify-start border-transparent bg-transparent text-left font-normal text-ink hover:bg-paper',
      },
      size: {
        default: 'min-h-9 px-3.5 py-1.5',
        /** 36 px square, for a button that holds only an icon. */
        icon: 'size-9 shrink-0 p-0',
        /** 32 px tall, 12 px text: for buttons repeated on every row of a long list (job sites). */
        sm: 'min-h-8 px-2.5 py-1 text-xs',
        /** No padding or height, 12 px text: for the `text` variant. */
        text: 'p-0 text-xs',
        /** 8 by 6 px, 13 px text: for the `menu` variant. */
        menu: 'gap-2 px-2 py-1.5',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

interface ButtonProps extends ComponentProps<'button'>, VariantProps<typeof buttonVariants> {
  /** Render the child (a link, say) with the button's look instead of a `<button>`. */
  asChild?: boolean;
}

function Button({ className, variant, size, asChild = false, ...props }: ButtonProps) {
  const Comp = asChild ? Slot : 'button';
  return <Comp className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

export { Button, buttonVariants };
