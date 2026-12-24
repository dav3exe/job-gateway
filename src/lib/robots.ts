/**
 * robots.txt as RFC 9309 reads it, for the gateway's own page reads (read_page, W1-3). The gateway is no named
 * crawler, so only the "*" group applies. Within it the longest matching rule wins, and Allow wins a tie; "*" is any
 * run of characters and a final "$" ends the path.
 *
 * Stricter than the RFC on purpose: a robots.txt the site refuses to show (401, 403, 429), fails to serve (5xx) or
 * that does not arrive means "read nothing", because a site that blocks the gateway there blocks it everywhere and
 * the owner's rule is never to get past a block. A missing robots.txt (any other 4xx) allows everything.
 */

export interface RobotsRules {
  /** False when the whole site is off limits (see above). */
  readable: boolean;
  allow: string[];
  disallow: string[];
}

export const ALLOW_ALL: RobotsRules = { readable: true, allow: [], disallow: [] };
export const DENY_ALL: RobotsRules = { readable: false, allow: [], disallow: [] };

/** The "*" group's rules (every group that names "*", merged, as the RFC says). */
export function parseRobots(text: string): RobotsRules {
  const allow: string[] = [];
  const disallow: string[] = [];
  let agents: string[] = [];
  let inRules = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === 'user-agent') {
      // A user-agent line after rules starts a new group.
      if (inRules) {
        agents = [];
        inRules = false;
      }
      agents.push(value.toLowerCase());
    } else if (key === 'allow' || key === 'disallow') {
      inRules = true;
      // An empty Disallow allows everything: it adds no rule.
      if (!agents.includes('*') || !value) continue;
      (key === 'allow' ? allow : disallow).push(value);
    }
  }
  return { readable: true, allow, disallow };
}

/** How an answer for /robots.txt translates into rules. */
export function robotsFromAnswer(status: number, text: string): RobotsRules {
  if (status >= 200 && status < 300) return parseRobots(text);
  if (status === 401 || status === 403 || status === 429 || status >= 500) return DENY_ALL;
  if (status >= 400) return ALLOW_ALL;
  return DENY_ALL;
}

/** How long a matching rule is (the whole rule, "*" and "$" included, as RFC 9309 and Google count it), or -1. */
function matchLength(pattern: string, path: string): number {
  const anchored = pattern.endsWith('$');
  const body = anchored ? pattern.slice(0, -1) : pattern;
  return wildcardMatch(body.split('*'), anchored, path) ? pattern.length : -1;
}

/**
 * Whether the path starts with parts[0], then holds the other parts in order ("*" between them), ending with the
 * last when anchored. Each part is found at its earliest place, which is enough for "*" alone and never
 * backtracks, so a rule with many "*" cannot stall the gateway the way a ".*" regex could.
 */
function wildcardMatch(parts: string[], anchored: boolean, path: string): boolean {
  const first = parts[0] ?? '';
  if (!path.startsWith(first)) return false;
  if (parts.length === 1) return !anchored || path.length === first.length;
  let at = first.length;
  for (const part of parts.slice(1, -1)) {
    const found = path.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  const last = parts[parts.length - 1] ?? '';
  return anchored ? path.length - last.length >= at && path.endsWith(last) : path.indexOf(last, at) >= 0;
}

/** Whether the path (with its query) may be read. */
export function isAllowed(rules: RobotsRules, pathWithQuery: string): boolean {
  if (!rules.readable) return false;
  const best = (patterns: string[]) => Math.max(-1, ...patterns.map((pattern) => matchLength(pattern, pathWithQuery)));
  const allowed = best(rules.allow);
  const disallowed = best(rules.disallow);
  return disallowed < 0 || allowed >= disallowed;
}
