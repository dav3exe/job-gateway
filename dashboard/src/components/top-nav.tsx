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

export function TopNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="tabbar flex">
      {LINKS.map((link) => (
        <Link key={link.href} href={link.href} aria-current={pathname === link.href ? 'page' : undefined}>
          {link.label}
        </Link>
      ))}
    </nav>
  );
}
