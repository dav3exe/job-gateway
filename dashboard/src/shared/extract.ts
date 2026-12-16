// Copied from src/lib/extract.ts by scripts/copy-shared.mjs. Edit it there.
const URL_PATTERN = /\bhttps?:\/\/[^\s<>"']+/gi;
const BARE_DOMAIN_PATTERN = /\b(?:www\.|bit\.ly\/|forms\.gle\/|lnkd\.in\/)[^\s<>"']+/gi;
const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const TRAILING_PUNCTUATION = /[.,;:!?)\]}*_]+$/;

/** Links in a post, in order, without duplicates or trailing punctuation. */
export function extractLinks(text: string | null): string[] {
  if (!text) return [];
  const found = [...(text.match(URL_PATTERN) ?? []), ...(text.match(BARE_DOMAIN_PATTERN) ?? [])]
    .map((link) => link.replace(TRAILING_PUNCTUATION, ''))
    .filter((link) => !/^https?:\/\/$/i.test(link));
  // A bare "www.x.com" that also appears inside a full URL is the same link.
  const unique = [...new Set(found)];
  return unique.filter((link) => !unique.some((other) => other !== link && other.includes(link)));
}

export function extractEmails(text: string | null): string[] {
  if (!text) return [];
  return [...new Set((text.match(EMAIL_PATTERN) ?? []).map((email) => email.toLowerCase()))];
}
