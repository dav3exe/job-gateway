import Link from 'next/link';
import { Globe, KeyRound, MailPlus, MessagesSquare, NotebookPen, UserRound } from 'lucide-react';

/** Named, so a step can say which icon it wants without passing a component around. */
const ICONS = { chats: MessagesSquare, inbox: MailPlus, site: Globe, instructions: NotebookPen, key: KeyRound, profile: UserRound } as const;

/**
 * A setup step's way forward: its icon and words, in ink with an underline, turning red on hover and
 * keyboard focus (Tolu, 10 Dec 2026), so it reads as something to click rather than a plain label.
 * Always the full address: on the page it names, `ScrollToHash` glides there; from a different query
 * (`/gateway?for=telegram`) the router goes to it first, so Write them still opens General.
 */
export function StepLink({ href, icon, children }: { href: string; icon: keyof typeof ICONS; children: string }) {
  const Icon = ICONS[icon];
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-1.5 text-[0.8125rem] font-bold whitespace-nowrap text-ink underline underline-offset-2 transition-colors duration-200 ease-out hover:text-red focus-visible:text-red"
    >
      <Icon aria-hidden className="size-4 shrink-0" strokeWidth={1.5} />
      {children}
    </Link>
  );
}
