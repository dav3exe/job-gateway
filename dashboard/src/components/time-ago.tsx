'use client';

import { useEffect, useState } from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatAgo, formatFull } from '@/lib/format';

const TICK_MS = 30_000;

/**
 * "3 min ago" that stays true while the page is open: recalculated in the browser every 30 s.
 * The exact time is in the tooltip. The server and browser clocks can differ by a moment, so the
 * first render may change by a minute when it hydrates; that difference is expected.
 */
export function TimeAgo({ iso, never = 'never' }: { iso: string | null; never?: string }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!iso) return;
    const timer = setInterval(() => {
      setNow(Date.now());
    }, TICK_MS);
    return () => {
      clearInterval(timer);
    };
  }, [iso]);

  if (!iso) return <span>{never}</span>;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <time dateTime={iso} suppressHydrationWarning>
          {formatAgo(iso, new Date(now))}
          {/* A tooltip does not open on tap or for a screen reader, so the exact time is also read out. */}
          <span className="sr-only" suppressHydrationWarning>
            {`, ${formatFull(iso)}`}
          </span>
        </time>
      </TooltipTrigger>
      <TooltipContent>{formatFull(iso)}</TooltipContent>
    </Tooltip>
  );
}
