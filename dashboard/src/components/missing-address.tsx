'use client';

import { usePathname } from 'next/navigation';

const MAX_SHOWN = 80;

/** The address that was asked for, as it was typed: readable letters instead of %20, and cut short when very long. */
export function MissingAddress() {
  const path = usePathname();
  let shown = path;
  try {
    shown = decodeURI(path);
  } catch {
    // A stray % is not an encoded letter: show the address as it came.
  }
  return <strong className="font-bold text-ink [overflow-wrap:anywhere]">{shown.length > MAX_SHOWN ? `${shown.slice(0, MAX_SHOWN)}…` : shown}</strong>;
}
