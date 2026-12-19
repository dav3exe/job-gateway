/**
 * The owner's "search for" text for a site, as short keyword groups. Job site searches AND their words together,
 * so a sentence ("full-stack developer, React, Node.js, remote, entry or mid level") finds nothing, while
 * "full-stack developer", "react" and "node.js" each find the right jobs (checked on Himalayas, 19 Dec 2026).
 * The same groups mark which listings match, as a hint for the agent; nothing is hidden because of them.
 */

/** Words that say nothing a job search can use: every listing the gateway reads is a job, and most are remote. */
const FILLER = new Set([
  'a', 'an', 'the', 'of', 'in', 'at', 'for', 'with', 'to', 'on', 'as', 'from', 'any', 'all', 'only', 'etc', 'e.g', 'eg', 'ie', 'i.e',
  'job', 'jobs', 'role', 'roles', 'position', 'positions', 'opening', 'openings', 'opportunity', 'opportunities', 'vacancy', 'vacancies',
  'work', 'working', 'remote', 'remotely', 'home', 'anywhere', 'worldwide', 'hybrid', 'onsite', 'on-site', 'level', 'like', 'such',
]);

/** Words that only narrow a search: alone they are no query ("entry" would match every listing that says entry). */
const QUALIFIERS = new Set(['entry', 'junior', 'jr', 'mid', 'middle', 'intermediate', 'senior', 'sr', 'lead', 'principal', 'staff', 'intern', 'internship', 'graduate', 'full-time', 'part-time', 'contract', 'freelance']);

const MAX_WORDS = 4;

/** Commas, semicolons, brackets, slashes ("React/TypeScript" is two skills) and "or"/"and" start a new group. */
const SEPARATORS = /[,;\n|()/]+|\s+(?:or|and|&)\s+/;

/** A chunk's words, keeping what job titles and skills use (node.js, c++, c#, full-stack), without filler. */
function cleanWords(chunk: string): string[] {
  return chunk
    .split(/\s+/)
    .map((word) => word.replace(/^[^a-z0-9#+]+|[^a-z0-9#+.]+$|\.$/g, ''))
    .filter((word) => word.length > 0 && !FILLER.has(word));
}

/** Keyword groups in the order the owner wrote them, lowercase, without repeats. */
export function searchGroups(text: string | null | undefined, max = 10): string[] {
  if (!text) return [];
  const groups: string[] = [];
  for (const chunk of text.toLowerCase().split(SEPARATORS)) {
    const words = cleanWords(chunk);
    if (words.length === 0 || words.every((word) => QUALIFIERS.has(word))) continue;
    const group = words.slice(0, MAX_WORDS).join(' ');
    if (!groups.includes(group)) groups.push(group);
    if (groups.length >= max) break;
  }
  return groups;
}

const LEVELS: Record<string, string> = {
  entry: 'Entry-level',
  junior: 'Entry-level',
  jr: 'Entry-level',
  graduate: 'Entry-level',
  intern: 'Entry-level',
  internship: 'Entry-level',
  mid: 'Mid-level',
  middle: 'Mid-level',
  intermediate: 'Mid-level',
  senior: 'Senior',
  sr: 'Senior',
};

/**
 * The job levels the owner named on their own ("entry or mid level"), as Himalayas' seniority values. Level words
 * inside a group ("junior frontend") stay in that group's search instead.
 */
export function searchLevels(text: string | null | undefined): string[] {
  if (!text) return [];
  const levels: string[] = [];
  for (const chunk of text.toLowerCase().split(SEPARATORS)) {
    const words = cleanWords(chunk);
    if (words.length === 0 || !words.every((word) => QUALIFIERS.has(word))) continue;
    for (const word of words) {
      const level = LEVELS[word];
      if (level && !levels.includes(level)) levels.push(level);
    }
  }
  return levels;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** A word found as a whole word, so "java" does not match "javascript". "-" and " " count as the same. */
function hasWord(haystack: string, word: string): boolean {
  const pattern = escapeRegExp(word).replace(/\\?-/g, '[- ]?');
  return new RegExp(`(^|[^a-z0-9])${pattern}($|[^a-z0-9+#])`, 'i').test(haystack);
}

/** The groups whose every word appears in the text. */
export function matchingGroups(groups: readonly string[], text: string): string[] {
  return groups.filter((group) => group.split(' ').every((word) => hasWord(text, word)));
}
