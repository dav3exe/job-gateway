import Link from 'next/link';

/** "Newer · Page n · Older" under a list. A missing link means there is no page that way. */
export function Pager({ page, newerHref, olderHref, label }: { page: number; newerHref: string | null; olderHref: string | null; label: string }) {
  if (!newerHref && !olderHref) return null;
  return (
    <nav aria-label={label} className="flex items-center justify-between gap-2 border-t border-line-soft px-2.5 py-2 text-xs">
      {newerHref ? (
        <Link href={newerHref} scroll={false} className="btn">
          Newer
        </Link>
      ) : (
        <span />
      )}
      <span className="num text-muted">Page {page}</span>
      {olderHref ? (
        <Link href={olderHref} scroll={false} className="btn">
          Older
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}
