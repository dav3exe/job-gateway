// Copied from src/lib/job-text.ts by scripts/copy-shared.mjs. Edit it there.
import { createHash } from 'node:crypto';
import { extractLinks } from './extract';
import { jaccard, specificLink, wordSet } from './similarity';

/** Share of distinct words two posts must have in common to count as the same job. */
const SIMILARITY_THRESHOLD = 0.8;
export const REPOST_WINDOW_DAYS = 30;

/** The text a decision is based on: message text, text read from its image, and its voice transcript. */
export function combinedText(...parts: (string | null | undefined)[]): string {
  return parts.filter((part): part is string => Boolean(part?.trim())).join('\n\n');
}

/** Same post pasted again (even with different spacing or emoji) gives the same fingerprint. */
export function fingerprint(text: string): string {
  const normalized = text
    .toLowerCase()
    .replace(/[^a-z0-9@.]+/g, ' ')
    .trim();
  return `text:${createHash('sha256').update(normalized).digest('hex').slice(0, 24)}`;
}

/** A test for other posts: true for a reworded repost of this text (the same specific link, or mostly the same words). */
export function repeatOf(text: string): (other: string) => boolean {
  const words = wordSet(text);
  const links = new Set(extractLinks(text).flatMap((link) => specificLink(link) ?? []));
  return (other) =>
    extractLinks(other).some((link) => {
      const specific = specificLink(link);
      return specific !== null && links.has(specific);
    }) || jaccard(words, wordSet(other)) >= SIMILARITY_THRESHOLD;
}
