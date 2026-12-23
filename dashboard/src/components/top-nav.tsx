'use client';

import { Bot, Briefcase, Cable, House, Inbox, MessageSquare, Search, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSlidingMark } from '@/hooks/use-sliding-mark';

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
  const current = (href: string) => pathname === href || (href === '/' && pathname === '/profile');
  const row = useSlidingMark<HTMLElement>(LINKS.find((link) => current(link.href))?.href ?? '');
  return (
    <nav ref={row} aria-label="Main" className="tabbar flex max-md:grid max-md:grid-cols-7">
      {LINKS.map((link) => (
        <Link key={link.href} href={link.href} aria-current={current(link.href) ? 'page' : undefined}>
          <link.icon aria-hidden className="tabbar-icon size-5" strokeWidth={1.5} />
          {link.label}
          {badges[link.href]}
        </Link>
      ))}
    </nav>
  );
}
