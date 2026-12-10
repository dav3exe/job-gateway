'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

/** also: other paths the tab stands for (Home at / and the full list at /jobs are both "Jobs"). */
const LINKS: readonly { href: string; label: string; also?: readonly string[] }[] = [
  { href: '/', label: 'Jobs', also: ['/jobs'] },
  { href: '/agent', label: 'Agent' },
  { href: '/search', label: 'Search' },
  { href: '/messages', label: 'Messages' },
  { href: '/sources', label: 'Sources' },
  { href: '/gateway', label: 'Gateway' },
];

/** badges: something to show after a tab's label, such as the count of job sites that need you (a server component). */
export function TopNav({ badges = {} }: { badges?: Partial<Record<string, React.ReactNode>> }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="tabbar flex">
      {LINKS.map((link) => (
        <Link key={link.href} href={link.href} aria-current={pathname === link.href || link.also?.includes(pathname) ? 'page' : undefined}>
          {link.label}
          {badges[link.href]}
        </Link>
      ))}
    </nav>
  );
}
