import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

/** Below 1024 px, the way back from something opened out of a list; `children` sits at the right end (its status). */
export function BackLink({ href, label, children }: { href: string; label: string; children?: ReactNode }) {
  return (
    <div className="-mb-2 flex items-center justify-between gap-3 lg:hidden">
      <Link href={href} scroll={false} className="-ml-1.5 inline-flex min-h-11 min-w-0 items-center gap-1 pr-2 pl-1 text-[0.8125rem] font-bold text-ink no-underline hover:underline">
        <ArrowLeft aria-hidden className="size-6 shrink-0" strokeWidth={1.75} />
        <span className="sr-only">Back to </span>
        <span className="truncate">{label}</span>
      </Link>
      {children}
    </div>
  );
}
