import type { JobStatus } from '@/schemas/gateway.schema';

/** Home's count tiles, in order. A plain module: the server page reads it too, and a 'use client' file cannot share values with the server. */
export const TILES: { status: JobStatus; label: string; short: string }[] = [
  { status: 'new', label: 'New', short: 'New' },
  { status: 'shortlisted', label: 'Shortlisted', short: 'Short' },
  { status: 'applied', label: 'Applied', short: 'Applied' },
  { status: 'skipped', label: 'Skipped', short: 'Skip' },
  { status: 'duplicate', label: 'Duplicates', short: 'Dupes' },
];
