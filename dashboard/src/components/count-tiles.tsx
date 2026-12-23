'use client';

import Link from 'next/link';
import { Count } from '@/components/count';
import { useSlidingMark } from '@/hooks/use-sliding-mark';
import { cn } from '@/lib/utils';

export interface CountTile {
  /** Unique within the strip. */
  key: string;
  label: string;
  value: number;
  href: string;
  current?: boolean;
  /** The New tile: a red numeral while the count is above zero. */
  signal?: boolean;
}

/**
 * The counts as one module split by hairlines (as in the mockup), one equal cell per count at every
 * width. Each cell links to its filtered list; an ink bar along the top slides to the current one.
 */
export function CountTiles({ tiles, className }: { tiles: CountTile[]; className?: string }) {
  const row = useSlidingMark<HTMLElement>(tiles.find((tile) => tile.current)?.key ?? '');
  return (
    <nav ref={row} aria-label="Job counts" className={cn('count-strip module relative grid divide-x divide-line-soft', className)} style={{ gridTemplateColumns: `repeat(${String(tiles.length)}, minmax(0, 1fr))` }}>
      {tiles.map((tile) => (
        <Link
          key={tile.key}
          href={tile.href}
          aria-current={tile.current ? 'page' : undefined}
          className="group/count block min-w-0 px-3 py-3.5 no-underline transition-colors duration-150 ease-out hover:bg-paper sm:px-5 sm:py-4.5"
        >
          <span className="block truncate text-xs font-medium text-muted transition-colors duration-150 ease-out group-hover/count:text-ink group-aria-[current=page]/count:text-ink">{tile.label}</span>
          <span className={cn('mt-1.5 block text-[1.5rem] leading-none font-bold tracking-[-0.02em] sm:mt-2 sm:text-[2.125rem]', tile.signal && tile.value > 0 && 'text-red')}>
            <Count value={tile.value} />
          </span>
        </Link>
      ))}
    </nav>
  );
}
