'use client';

import { Bot, Briefcase, Cable, Inbox, MessageSquare, Search, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

/**
 * also: other paths the tab stands for (Home at / and the full list at /jobs are both "Jobs").
 * icon: shown above the label on phones only, where the six tabs become equal columns.
 */
const LINKS: readonly { href: string; label: string; icon: LucideIcon; also?: readonly string[] }[] = [
  { href: '/', label: 'Jobs', icon: Briefcase, also: ['/jobs'] },
  { href: '/agent', label: 'Agent', icon: Bot },
  { href: '/search', label: 'Search', icon: Search },
  { href: '/messages', label: 'Messages', icon: MessageSquare },
  { href: '/sources', label: 'Sources', icon: Inbox },
  { href: '/gateway', label: 'Gateway', icon: Cable },
];

/** badges: something to show after a tab's label, such as the count of job sites that need you (a server component). */
export function TopNav({ badges = {} }: { badges?: Partial<Record<string, React.ReactNode>> }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="tabbar flex max-md:grid max-md:grid-cols-6">
      {LINKS.map((link) => (
        <Link key={link.href} href={link.href} aria-current={pathname === link.href || link.also?.includes(pathname) ? 'page' : undefined}>
          <link.icon aria-hidden className="tabbar-icon size-4" strokeWidth={1.5} />
          {link.label}
          {badges[link.href]}
        </Link>
      ))}
    </nav>
  );
}
