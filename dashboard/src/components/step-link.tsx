'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Globe, MailPlus, MessagesSquare, NotebookPen } from 'lucide-react';

/** Named, not passed in: a server component cannot hand a component to a client one. */
const ICONS = { chats: MessagesSquare, inbox: MailPlus, site: Globe, instructions: NotebookPen } as const;

const CLASSES =
  'inline-flex items-center gap-1.5 text-[0.8125rem] font-bold whitespace-nowrap text-ink underline underline-offset-2 transition-colors duration-200 ease-out hover:text-red focus-visible:text-red';

/**
 * A setup step's way forward: its icon and words, in ink with an underline, turning red on hover and
 * keyboard focus (Tolu, 10 Dec 2026), so it reads as something to click rather than a plain label.
 * A link to a place on the page already open is a plain anchor: the browser's own jump fires
 * `hashchange`, so `ScrollToHash` opens the place and puts the cursor in its box (Write them).
 */
export function StepLink({ href, icon, children }: { href: string; icon: keyof typeof ICONS; children: string }) {
  const Icon = ICONS[icon];
  const pathname = usePathname();
  const [path, hash] = href.split('#');
  const content = (
    <>
      <Icon aria-hidden className="size-4 shrink-0" strokeWidth={1.5} />
      {children}
    </>
  );
  if (hash && !path?.includes('?') && path === pathname) {
    return (
      <a href={`#${hash}`} className={CLASSES}>
        {content}
      </a>
    );
  }
  return (
    <Link href={href} className={CLASSES}>
      {content}
    </Link>
  );
}
