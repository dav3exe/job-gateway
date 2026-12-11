/**
 * Splits text into what a reader sees as single characters (grapheme clusters), so a flag (🇳🇬), a joined
 * emoji (👩‍💻) or a letter with its accents is never cut apart. `String.slice` counts UTF-16 units and could
 * leave half an emoji, which renders as "\uFFFD" and, serialised differently on the server and in the
 * browser, breaks hydration; code points alone still split flags and joined emoji.
 */
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

function charsOf(text: string): string[] {
  return Array.from(graphemes.segment(text), (part) => part.segment);
}

/** The first `max` characters of `text`, each emoji or accented letter counted as one. */
export function firstChars(text: string, max: number): string {
  return charsOf(text).slice(0, max).join('');
}

/** How many characters `text` has, counted the same way as `firstChars`. */
export function charCount(text: string): number {
  return charsOf(text).length;
}
