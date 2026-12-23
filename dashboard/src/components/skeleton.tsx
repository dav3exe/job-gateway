import type { ReactNode } from 'react';
import { Module } from '@/components/module';
import { cn } from '@/lib/utils';

/**
 * Loading placeholders. Every page's loading state is built from these in the shape of the page that will
 * replace it (page-skeletons.tsx), so nothing jumps when data lands; the bars carry the shimmer (.skeleton in
 * globals.css). They are decoration: hidden from screen readers, which get one "Loading" line from SkelPage.
 */

/** One shimmering bar. Give it a height and a width; the default is a line of body text. */
export function Skel({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn('skeleton h-3.5 w-full', className)} />;
}

/** Lines of text, the last shorter, like a paragraph. */
export function SkelLines({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div aria-hidden="true" className={cn('flex flex-col gap-2', className)}>
      {Array.from({ length: lines }, (_, index) => (
        <Skel key={index} className={index === lines - 1 && lines > 1 ? 'w-3/5' : index % 2 === 1 ? 'w-11/12' : 'w-full'} />
      ))}
    </div>
  );
}

/** A list row: a square picture or marker, two lines, and a badge at the right. */
export function SkelRow({ picture = false, badge = true, className }: { picture?: boolean; badge?: boolean; className?: string }) {
  return (
    <div aria-hidden="true" className={cn('flex items-center gap-3 border-b border-line-soft px-5 py-3.5 last:border-b-0', className)}>
      {picture ? <Skel className="size-8 shrink-0" /> : null}
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <Skel className="h-3.5 w-2/3" />
        <Skel className="h-3 w-1/3" />
      </div>
      {badge ? <Skel className="h-5 w-14 shrink-0" /> : null}
    </div>
  );
}

/** A list of rows. */
export function SkelRows({ count = 4, picture, badge }: { count?: number; picture?: boolean; badge?: boolean }) {
  return (
    <div aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <SkelRow key={index} picture={picture} badge={badge} />
      ))}
    </div>
  );
}

/** A module with its real title, so the head reads like the page that is coming, and placeholders for its body. */
export function SkelModule({ title, className, children }: { title: string; className?: string; children?: ReactNode }) {
  return (
    <Module title={title} className={className}>
      {children ?? <SkelRows />}
    </Module>
  );
}

/** A row of joined filter tabs, like TabRow. */
export function SkelTabs({ widths = ['w-20', 'w-28', 'w-32'] }: { widths?: string[] }) {
  return (
    <div aria-hidden="true" className="filter-row gap-1">
      {widths.map((width, index) => (
        <Skel key={index} className={cn('h-8', width)} />
      ))}
    </div>
  );
}

/** The page's own title (the real one where it is fixed) and placeholder intro lines, in PageHeader's room. */
export function SkelHeader({ title, intro = 2, className }: { title?: string; intro?: number; className?: string }) {
  return (
    <header className={cn('flex flex-wrap items-end justify-between gap-x-6 gap-y-2 pb-1', className)}>
      <div className="min-w-0 max-w-2xl flex-1">
        {title ? <h1 className="text-[1.75rem] leading-[1.15] font-bold tracking-[-0.02em] sm:text-[2.125rem]">{title}</h1> : <Skel className="h-8 w-64 max-w-full sm:h-10" />}
        {intro > 0 ? <SkelLines lines={intro} className="mt-2.5 max-w-xl" /> : null}
      </div>
    </header>
  );
}

/** The loading page: the page shell, announced once to screen readers. */
export function SkelPage({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div role="status" aria-busy="true" className={cn('page-shell', className)}>
      <span className="sr-only">Loading {label}</span>
      {children}
    </div>
  );
}
