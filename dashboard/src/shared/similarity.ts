// Copied from src/lib/similarity.ts by scripts/copy-shared.mjs. Edit it there.
/** Distinct words of 3+ letters or digits, lower-cased. Emoji, punctuation and spacing are ignored. */
export function wordSet(text: string): Set<string> {
  return new Set(text.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []);
}

/** Share of distinct words the two texts have in common (0 to 1). */
export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const word of a) if (b.has(word)) shared += 1;
  return shared / (a.size + b.size - shared);
}

/**
 * A link that identifies one specific job: host plus a real path, without tracking parameters.
 * Bare domains and short paths like "/careers" are shared by many jobs, so they return null.
 */
export function specificLink(link: string): string | null {
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(link) ? link : `https://${link}`);
  } catch {
    return null;
  }
  const path = url.pathname.replace(/\/+$/, '').toLowerCase();
  const segments = path.split('/').filter(Boolean);
  const generic = segments.length === 0 || (segments.length === 1 && /^(careers?|jobs?|vacanc(y|ies)|apply|work-with-us)$/.test(segments[0] ?? ''));
  if (generic) return null;
  // Form links (forms.gle/abc, docs.google.com/forms/...) are specific by their id, which is in the path.
  return `${url.hostname.replace(/^www\./, '').toLowerCase()}${path}`;
}
