'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Which rows came in while the list was on screen, so they can be pointed out once. `list` names what the list shows
 * (its filter and page): another list starts afresh, and its rows are not arrivals.
 */
export function useArrivals(list: string, ids: readonly string[]): ReadonlySet<string> {
  const seen = useRef<{ list: string; ids: Set<string> } | null>(null);
  const [arrived, setArrived] = useState<ReadonlySet<string>>(new Set());
  const joined = ids.join(' ');
  useEffect(() => {
    // Nothing yet: the list is still loading, so what comes next is its first page.
    if (joined === '') return;
    const now = joined.split(' ');
    const before = seen.current;
    seen.current = { list, ids: new Set([...(before?.list === list ? before.ids : []), ...now]) };
    setArrived(before?.list === list ? new Set(now.filter((id) => !before.ids.has(id))) : new Set());
  }, [list, joined]);
  return arrived;
}
