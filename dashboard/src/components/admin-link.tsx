'use client';

import { ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

/**
 * The top bar's way to the admin page, shown to admins only. It sits beside Sign out rather than among the
 * tabs: those are the owner's job pages, and phones have no room for an eighth.
 */
export function AdminLink() {
  const path = usePathname();
  const current = path === '/admin' || path.startsWith('/admin/');
  return (
    // Below 1280 px an icon, so the bar stays one line with every connection mark and tab count
    // showing (measured 16 Dec 2026; at 768 px that also takes a 32 px wide link).
    <Tooltip>
      <TooltipTrigger asChild>
        <Link
          href="/admin"
          prefetch={false}
          aria-current={current ? 'page' : undefined}
          className={`flex min-h-10 min-w-10 md:max-lg:min-w-8 items-center justify-center px-2 text-xs font-medium hover:text-white ${current ? 'text-white shadow-[inset_0_-2px_0_var(--color-red)]' : 'text-[#b9b9c1]'}`}
        >
          <ShieldCheck aria-hidden className="size-4 xl:hidden" strokeWidth={1.75} />
          <span className="max-xl:sr-only">Admin</span>
        </Link>
      </TooltipTrigger>
      <TooltipContent className="xl:hidden">Admin</TooltipContent>
    </Tooltip>
  );
}
