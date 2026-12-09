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

/** A strip of count modules, one column per tile at every width. Each tile links to its filtered list. */
export function CountTiles({ tiles, className }: { tiles: CountTile[]; className?: string }) {
  return (
    <div className={cn('grid gap-1.5 sm:gap-2', className)} style={{ gridTemplateColumns: `repeat(${String(tiles.length)}, minmax(0, 1fr))` }}>
      {tiles.map((tile) => (
        <Link
          key={tile.key}
          href={tile.href}
          aria-current={tile.current ? 'page' : undefined}
          className={cn('module block p-1.5 no-underline sm:p-2', tile.current && 'is-active')}
        >
          <span className="flex items-center gap-1 text-[0.6875rem] font-bold sm:gap-1.5 sm:text-xs">
            <span aria-hidden className={cn('h-3 w-1 shrink-0', tile.signal ? 'bg-red' : 'bg-ink')} />
            <span className="sm:hidden">{tile.short ?? tile.label}</span>
            <span className="hidden sm:inline">{tile.label}</span>
          </span>
          <span className={cn('num mt-1 block text-xl font-bold sm:text-2xl', tile.signal && tile.value > 0 && 'text-red')}>{tile.value}</span>
        </Link>
      ))}
    </div>
  );
}
