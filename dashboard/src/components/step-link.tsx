import Link from 'next/link';
import { Bot, Globe, KeyRound, MailPlus, MessagesSquare, NotebookPen, UserRound } from 'lucide-react';

/** Named, so a step can say which icon it wants without passing a component around. */
const ICONS = { chats: MessagesSquare, inbox: MailPlus, site: Globe, instructions: NotebookPen, key: KeyRound, profile: UserRound, agent: Bot } as const;

/**
 * A setup step's way forward: its icon and words, in ink with an underline, so it reads as something to click rather than a plain label.
 * Always the full address: on the page it names, `ScrollToHash` glides there; from a different query
 * (`/agent?view=instructions&for=telegram`) the router goes to it first, so Write it still opens the ones for everything.
 */
export function StepLink({ href, icon, children }: { href: string; icon: keyof typeof ICONS; children: string }) {
  const Icon = ICONS[icon];
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-1.5 text-[0.8125rem] font-medium whitespace-nowrap text-ink underline"
    >
      <Icon aria-hidden className="size-4 shrink-0" strokeWidth={1.5} />
      {children}
    </Link>
  );
}
