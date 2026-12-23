'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { useSlidingMark } from '@/hooks/use-sliding-mark';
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
  /** false keeps the page where it is when a tab is chosen (tabs inside a long page). */
  scroll?: boolean;
  /** `page` is the larger one, for choosing between a page's own pages; on phones it fills the width. */
  size?: 'filter' | 'page';
  className?: string;
}

/** The row of filter tabs: links that keep the choice in the URL. An ink block slides to the current one. */
export function TabRow({ label, tabs, scroll, size = 'filter', className }: TabRowProps) {
  const row = useSlidingMark<HTMLElement>(tabs.find((tab) => tab.current)?.key ?? '');
  return (
    <nav ref={row} aria-label={label} className={cn('filter-row', size === 'page' && 'is-page', className)}>
      {tabs.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href}
          scroll={scroll}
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
