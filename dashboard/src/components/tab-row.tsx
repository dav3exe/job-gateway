'use client';

import Link from 'next/link';
import { useLayoutEffect, useRef, type MouseEvent, type ReactNode } from 'react';
import { useSlidingMark } from '@/hooks/use-sliding-mark';
import { holdPlace } from '@/lib/hold-place';
import { cn } from '@/lib/utils';

export interface Tab {
  /** Unique within the row. */
  key: string;
  href: string;
  label: ReactNode;
  /**
   * A 16 px icon before the label, so a tab is known at a glance (Sources' kinds, Search's apps). Draw it in
   * currentColor (lucide's default, or SourceIcon tone="current") so it turns white on the current tab.
   */
  icon?: ReactNode;
  current: boolean;
  /** Shown after the label in tabular numerals, e.g. "Chats 12". */
  count?: number;
  /** Items in this tab waiting on the owner: adds "2 need you" in red when above zero. */
  needsYou?: number;
  /** The same as a small red count, where the words have no room. */
  alert?: number;
}

interface TabRowProps {
  /** What the tabs choose between, for screen readers ("Filter decisions"). */
  label: string;
  tabs: Tab[];
  /** The page is made on the server (the admin area), so choosing a tab has to ask it for the page. */
  fromServer?: boolean;
  /** `page` is the larger one, for choosing between a page's own pages; on phones it fills the width. */
  size?: 'filter' | 'page';
  className?: string;
}

/**
 * The row of filter tabs: links that keep the choice in the URL. An ink block slides to the current one.
 * Choosing one never moves the page (Tolu, 23 Dec 2026). The signed-in pages read their address in the browser
 * (useAddress), so there it only changes the address: nothing is fetched but the new tab's own data. Opening a tab in
 * a new window, or without JavaScript, still works as any link does.
 */
export function TabRow({ label, tabs, fromServer = false, size = 'filter', className }: TabRowProps) {
  const current = tabs.find((tab) => tab.current)?.key ?? '';
  const row = useSlidingMark<HTMLElement>(current);
  /** Where the row was on screen when a tab was pressed. */
  const pressedAt = useRef<number | null>(null);
  // The words above it may take more or fewer lines on the new tab: the row stays under the finger all the same.
  useLayoutEffect(() => {
    const before = pressedAt.current;
    pressedAt.current = null;
    if (before === null || !row.current || window.scrollY <= 0) return;
    const moved = row.current.getBoundingClientRect().top - before;
    if (moved === 0) return;
    holdPlace(moved);
    window.scrollBy({ top: moved, behavior: 'instant' });
  }, [current, row]);
  const choose = (event: MouseEvent<HTMLAnchorElement>, tab: Tab) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    holdPlace();
    pressedAt.current = row.current?.getBoundingClientRect().top ?? null;
    if (fromServer) return;
    event.preventDefault();
    if (!tab.current || window.location.pathname + window.location.search !== tab.href) window.history.pushState(null, '', tab.href);
  };
  return (
    <nav ref={row} aria-label={label} className={cn('filter-row', size === 'page' && 'is-page', className)}>
      {tabs.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href}
          scroll={false}
          prefetch={fromServer ? undefined : false}
          onClick={(event) => choose(event, tab)}
          aria-current={tab.current ? 'page' : undefined}
          className="filter-tab"
        >
          {tab.icon}
          <span>{tab.label}</span>
          {tab.count !== undefined ? <span className="num">{tab.count}</span> : null}
          {/* Red only with its words, and only when something actually waits. */}
          {tab.needsYou !== undefined && tab.needsYou > 0 ? <span className="filter-tab-alert num">{tab.needsYou} {tab.needsYou === 1 ? 'needs' : 'need'} you</span> : null}
          {tab.alert ? (
            <span className="tab-count num">
              {tab.alert}
              <span className="sr-only"> {tab.alert === 1 ? 'needs' : 'need'} you</span>
            </span>
          ) : null}
        </Link>
      ))}
    </nav>
  );
}
