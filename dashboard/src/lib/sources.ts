import type { SourcePlatform } from '@/components/source-icon';

/** "whatsapp,telegram" from the URL as a list, keeping only allowed values. */
export function parseSources<T extends SourcePlatform>(value: string | undefined, allowed: readonly T[]): T[] {
  if (!value) return [];
  return value.split(',').filter((part): part is T => (allowed as readonly string[]).includes(part));
}
