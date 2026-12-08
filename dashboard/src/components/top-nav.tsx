'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const LINKS = [
  { href: '/', label: 'Jobs' },
  { href: '/agent', label: 'Agent' },
  { href: '/search', label: 'Search' },
  { href: '/messages', label: 'Messages' },
  { href: '/sources', label: 'Sources' },
  { href: '/gateway', label: 'Gateway' },
] as const;

/** badges: something to show after a tab's label, such as the count of job sites that need you (a server component). */
export function TopNav({ badges = {} }: { badges?: Partial<Record<(typeof LINKS)[number]['href'], React.ReactNode>> }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="tabbar flex">
      {LINKS.map((link) => (
        <Link key={link.href} href={link.href} aria-current={pathname === link.href ? 'page' : undefined}>
          {link.label}
          {badges[link.href]}
        </Link>
      ))}
    </nav>
  );
}
