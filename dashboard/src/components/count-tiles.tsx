import Link from 'next/link';
import { cn } from '@/lib/utils';

export interface CountTile {
  /** Unique within the strip. */
  key: string;
  label: string;
  /** A shorter label for phones ("Short", "Dupes"); the full label is used when absent. */
  short?: string;
  value: number;
  href: string;
  current?: boolean;
  /** The New tile: a red bar, and a red numeral while the count is above zero. */
  signal?: boolean;
}

/**
 * The counts as one module split by hairlines (as in the mockup), one equal cell per count at every
 * width. Each cell links to its filtered list; the current one gets the selected row's paper and ink ring.
 */
export function CountTiles({ tiles, className }: { tiles: CountTile[]; className?: string }) {
  return (
    <nav aria-label="Job counts" className={cn('module grid divide-x divide-line', className)} style={{ gridTemplateColumns: `repeat(${String(tiles.length)}, minmax(0, 1fr))` }}>
      {tiles.map((tile) => (
        <Link
          key={tile.key}
          href={tile.href}
          aria-current={tile.current ? 'page' : undefined}
          className="block min-w-0 px-2 py-2.5 no-underline transition-colors duration-200 ease-out hover:bg-paper aria-[current=page]:bg-paper aria-[current=page]:shadow-[inset_0_0_0_1px_var(--color-ink)] sm:px-4 sm:py-4"
        >
          <span className="flex items-center gap-1 text-[0.6875rem] font-bold sm:gap-1.5 sm:text-xs">
            <span aria-hidden className={cn('h-3 w-1 shrink-0', tile.signal ? 'bg-red' : 'bg-ink')} />
            <span className="truncate sm:hidden">{tile.short ?? tile.label}</span>
            <span className="hidden truncate sm:inline">{tile.label}</span>
          </span>
          <span className={cn('num mt-1.5 block text-[1.375rem] leading-none font-bold sm:mt-2.5 sm:text-[2rem]', tile.signal && tile.value > 0 && 'text-red')}>{tile.value}</span>
        </Link>
      ))}
    </nav>
  );
}
