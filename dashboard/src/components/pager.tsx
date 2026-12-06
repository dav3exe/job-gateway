import Link from 'next/link';
import { Button } from '@/components/ui/button';

/**
 * "Newer · Page n · Older" under a list. A missing link means there is no page that way.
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
      {newerHref ? (
        <Button asChild>
          <Link href={newerHref} scroll={!keepScroll}>
            {backLabel}
          </Link>
        </Button>
      ) : (
        <span />
      )}
      <span className="num text-muted">Page {page}</span>
      {olderHref ? (
        <Button asChild>
          <Link href={olderHref} scroll={!keepScroll}>
            {forwardLabel}
          </Link>
        </Button>
      ) : (
        <span />
      )}
    </nav>
  );
}
