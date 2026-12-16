import Link from 'next/link';
import { Button } from '@/components/ui/button';

/**
 * "Newer · Page n · Older" under a list. A missing link means there is no page that way: its button stays in
 * place, greyed out and disabled, so the controls never jump or vanish at either end (Tolu, 11 Dec 2026).
 * A list that fits on one page shows no pager at all.
 * Moving to another page scrolls back to the top, so the new page is read from its first row,
 * unless keepScroll is set: then the page stays where it is and the list scrolls itself into place.
 */
export function Pager({
  page,
  newerHref,
  olderHref,
  label,
  backLabel = 'Newer',
  forwardLabel = 'Older',
  keepScroll = false,
}: {
  page: number;
  newerHref: string | null;
  olderHref: string | null;
  label: string;
  /** Lists in time order say Newer / Older; other lists (chats to choose from) say Previous / More. */
  backLabel?: string;
  forwardLabel?: string;
  /** Do not jump to the top; the page glides to its own target (see ScrollToHash). */
  keepScroll?: boolean;
}) {
  if (!newerHref && !olderHref) return null;
  return (
    <nav aria-label={label} className="flex items-center justify-between gap-2 border-t border-line-soft px-2.5 py-2 text-xs">
      <PagerButton href={newerHref} keepScroll={keepScroll} label={backLabel} />
      <span className="num text-muted">Page {page}</span>
      <PagerButton href={olderHref} keepScroll={keepScroll} label={forwardLabel} />
    </nav>
  );
}

/** A page link, or the same button greyed out and disabled when there is no page that way. */
function PagerButton({ href, keepScroll, label }: { href: string | null; keepScroll: boolean; label: string }) {
  if (!href) {
    return (
      <Button type="button" disabled className="border-line text-muted disabled:cursor-not-allowed disabled:hover:bg-white">
        {label}
      </Button>
    );
  }
  return (
    <Button asChild>
      <Link href={href} scroll={!keepScroll}>
        {label}
      </Link>
    </Button>
  );
}
