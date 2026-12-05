import Link from 'next/link';

/**
 * "Newer · Page n · Older" under a list. A missing link means there is no page that way.
 * Moving to another page scrolls back to the top, so the new page is read from its first row.
 */
export function Pager({
  page,
  newerHref,
  olderHref,
  label,
  backLabel = 'Newer',
  forwardLabel = 'Older',
}: {
  page: number;
  newerHref: string | null;
  olderHref: string | null;
  label: string;
  /** Lists in time order say Newer / Older; other lists (chats to choose from) say Previous / More. */
  backLabel?: string;
  forwardLabel?: string;
}) {
  if (!newerHref && !olderHref) return null;
  return (
    <nav aria-label={label} className="flex items-center justify-between gap-2 border-t border-line-soft px-2.5 py-2 text-xs">
      {newerHref ? (
        <Link href={newerHref} className="btn">
          {backLabel}
        </Link>
      ) : (
        <span />
      )}
      <span className="num text-muted">Page {page}</span>
      {olderHref ? (
        <Link href={olderHref} className="btn">
          {forwardLabel}
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}
