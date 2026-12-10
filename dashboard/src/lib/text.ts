/**
 * The first `max` characters of `text`, counting each emoji or other character outside the basic plane as
 * one. `String.slice` counts UTF-16 units and can cut such a character in half: the lone half renders as
 * "\uFFFD" and, being serialised differently on the server and in the browser, breaks hydration.
 */
export function firstChars(text: string, max: number): string {
  return Array.from(text).slice(0, max).join('');
}

/** How many characters `text` has, counted the same way as `firstChars`. */
export function charCount(text: string): number {
  return Array.from(text).length;
}
