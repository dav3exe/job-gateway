import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import type { ReactNode } from 'react';

interface PageHeaderProps {
  title: string;
  /** Set when something moves focus to the title (BackToTop, a skip target). */
  id?: string;
  /** One or two short lines under the title. */
  children?: ReactNode;
  /** Lets the intro run on one line where there is room, on a page that needs its height for the work below. */
  wide?: boolean;
  /** A link at the right, level with the intro ("See new jobs"). */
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
    <Link href={action.href} className="group/go inline-flex min-h-9 items-center gap-1.5 text-[0.8125rem] font-bold text-ink underline">
      {action.label}
      <ArrowRight aria-hidden className="size-4 transition-transform duration-200 ease-land group-hover/go:translate-x-1" strokeWidth={1.75} />
    </Link>
  ) : null;
  if (corner) {
    return (
      <header className="flex items-start justify-between gap-4 pb-1">
        <div className="min-w-0 max-w-2xl">
          <h1 id={id} tabIndex={id ? -1 : undefined} className="text-[1.75rem] leading-[1.15] font-bold tracking-[-0.02em] sm:text-[2.125rem]">
            {title}
          </h1>
          {children ? <div className="mt-2 text-base text-muted text-pretty">{children}</div> : null}
          {link ? <div className="mt-2.5">{link}</div> : null}
        </div>
        <div className="shrink-0">{corner}</div>
      </header>
    );
  }
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 pb-1">
      <div className={wide ? 'min-w-0' : 'min-w-0 max-w-2xl'}>
        <h1 id={id} tabIndex={id ? -1 : undefined} className="text-[1.75rem] leading-[1.15] font-bold tracking-[-0.02em] sm:text-[2.125rem]">
          {title}
        </h1>
        {children ? <div className="mt-2 text-base text-muted text-pretty">{children}</div> : null}
      </div>
      {link}
    </header>
  );
}
