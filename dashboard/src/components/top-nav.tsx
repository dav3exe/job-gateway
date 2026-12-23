'use client';

import { Bot, Briefcase, Cable, House, Inbox, MessageSquare, Search, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

/**
 * The profile (/profile) belongs to Home, which has the icon that opens it.
 * Home (/) and the full jobs list (/jobs) are separate tabs, as in the mockup.
 * icon: shown above the label on phones only, where the seven tabs become equal columns.
 */
const LINKS: readonly { href: string; label: string; icon: LucideIcon }[] = [
  { href: '/', label: 'Home', icon: House },
  { href: '/jobs', label: 'Jobs', icon: Briefcase },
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
    <nav aria-label="Main" className="tabbar flex max-md:grid max-md:grid-cols-7">
      {LINKS.map((link) => (
        <Link key={link.href} href={link.href} aria-current={pathname === link.href || (link.href === '/' && pathname === '/profile') ? 'page' : undefined}>
          <link.icon aria-hidden className="tabbar-icon size-4" strokeWidth={1.5} />
          {link.label}
          {badges[link.href]}
        </Link>
      ))}
    </nav>
  );
}
