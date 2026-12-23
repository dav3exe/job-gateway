import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import type { ReactNode } from 'react';

interface PageHeaderProps {
  title: string;
  /** Set when something moves focus to the title (BackToTop, a skip target). */
  id?: string;
  /** One or two short lines under the title. */
  children?: ReactNode;
  /** Lets the intro run on one line where there is room, on a page that needs its height for the work below. */
  wide?: boolean;
  /** A link at the right, level with the intro ("Go to new jobs"). */
  action?: { href: string; label: string };
  /** A control at the top right, level with the title on every screen; the action then sits under the intro. */
  corner?: ReactNode;
}

/**
 * The page's own title and a line or two on what it is for. One per page, above its modules, inside the
 * page shell, which gives it its room above; the shell's gap sets the space below.
 */
export function PageHeader({ title, id, children, wide = false, action, corner }: PageHeaderProps) {
  const link = action ? (
    <Link href={action.href} className="inline-flex items-center gap-1 text-[0.8125rem] font-bold text-ink underline underline-offset-2">
      {action.label}
      <ArrowUpRight aria-hidden className="size-4" strokeWidth={1.5} />
    </Link>
  ) : null;
  if (corner) {
    return (
      <header className="flex items-start justify-between gap-4 pb-1">
        <div className="min-w-0 max-w-2xl">
          <h1 id={id} tabIndex={id ? -1 : undefined} className="text-[1.625rem] leading-tight font-bold sm:text-[2rem]">
            {title}
          </h1>
          {children ? <div className="mt-1.5 text-base text-muted">{children}</div> : null}
          {link ? <div className="mt-2.5">{link}</div> : null}
        </div>
        <div className="shrink-0">{corner}</div>
      </header>
    );
  }
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 pb-1">
      <div className={wide ? 'min-w-0' : 'min-w-0 max-w-2xl'}>
        <h1 id={id} tabIndex={id ? -1 : undefined} className="text-[1.625rem] leading-tight font-bold sm:text-[2rem]">
          {title}
        </h1>
        {children ? <div className="mt-1.5 text-base text-muted">{children}</div> : null}
      </div>
      {link}
    </header>
  );
}
