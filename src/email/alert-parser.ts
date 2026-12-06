/**
 * Turns a job alert email into job listings by plain pattern matching. No AI is involved.
 * - LinkedIn, Indeed: each link to a single job in the HTML becomes one listing, titled by the link's
 *   text. Not yet checked against real alert emails: the link patterns are the sites' public job URLs.
 * - The HR Hub: one "New job" post per email, read from the plain text (shape checked against a real
 *   email on 6 Dec 2026). Its other mail (feed updates, messages, bootcamp news) gives nothing.
 */

export interface AlertJob {
  url: string;
  title: string;
  site: 'linkedin' | 'indeed' | 'hrhub';
  /** The listing text, when the email carries it (The HR Hub). */
  description?: string;
}

/** The parts of a parsed email the readers use. */
export interface AlertEmail {
  html: string;
  /** Plain text: the text part, or text made from the HTML when there is none. */
  text: string;
  subject: string;
}

const ANCHOR = /<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
/** Link texts that are buttons, not job titles. */
const NOT_A_TITLE = /^(view( job)?|apply( now)?|see (all|more)( jobs)?|easy apply|save|unsubscribe|learn more|jobs?)$/i;

/** The named HTML codes job alert emails use (LinkedIn writes "Company &middot; Location"). */
const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
  nbsp: ' ',
  middot: '·',
  bull: '•',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  laquo: '«',
  raquo: '»',
  trade: '™',
  reg: '®',
  copy: '©',
  euro: '€',
  pound: '£',
  times: '×',
  zwj: '',
  zwnj: '',
  shy: '',
};

/**
 * HTML codes to text in one pass, so "&amp;lt;" becomes "&lt;" and not "<". Numeric codes (&#183;,
 * &#xB7;) and the names above are decoded; an unknown name is left as it is.
 */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z][a-z0-9]{1,31});/gi, (whole, code: string) => {
    if (code.startsWith('#')) {
      const point = code[1] === 'x' || code[1] === 'X' ? Number.parseInt(code.slice(2), 16) : Number.parseInt(code.slice(1), 10);
      return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : whole;
    }
    return NAMED_ENTITIES[code] ?? whole;
  });
}

/**
 * A link text that is the same title twice ("Full Stack DeveloperFull Stack Developer"), as when an email
 * puts a phone and a desktop copy of the title inside one link, becomes one title. Anything else is kept.
 */
export function collapseRepeatedTitle(text: string): string {
  return /^(.{3,}?)\s*\1$/s.exec(text)?.[1]?.trim() ?? text;
}

/** The one canonical page for a job link in an alert, or null when it is not a single job. */
export function canonicalJobUrl(href: string): { url: string; site: AlertJob['site'] } | null {
  let url: URL;
  try {
    url = new URL(decodeEntities(href));
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (host === 'linkedin.com' || host.endsWith('.linkedin.com')) {
    const id = /\/(?:comm\/)?jobs\/view\/(\d+)/.exec(url.pathname)?.[1];
    return id ? { url: `https://www.linkedin.com/jobs/view/${id}`, site: 'linkedin' } : null;
  }
  if (host === 'indeed.com' || host.endsWith('.indeed.com')) {
    const jk = url.searchParams.get('jk') ?? url.searchParams.get('vjk');
    return jk && /^[a-z0-9]+$/i.test(jk) ? { url: `https://${host}/viewjob?jk=${jk}`, site: 'indeed' } : null;
  }
  return null;
}

const HR_HUB_HOST = 'careers.thehrhub.com.ng';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WEB_LINK = /https?:\/\/[^\s<>"')\]]+/gi;
const READ_IT = /^read it in my feed\b/i;

/** The HR Hub feed post a link points to, as https://careers.thehrhub.com.ng/feed?post=<uuid>, or null. */
export function hrHubPostUrl(href: string): string | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== HR_HUB_HOST) return null;
  if (url.pathname.replace(/\/+$/, '') !== '/feed') return null;
  const post = url.searchParams.get('post');
  return post && UUID.test(post) ? `https://${HR_HUB_HOST}/feed?post=${post.toLowerCase()}` : null;
}

/**
 * The one job in an HR Hub "New job" email: the line after "New job" is the title, the lines up to
 * "Read it in My Feed" are the description, and that link is the job. Any other HR Hub mail gives [].
 */
function parseHrHubEmail(text: string, subject: string): AlertJob[] {
  const lines = text.split(/\r?\n/).map((line) => line.trim());
  const start = lines.findIndex((line) => /^new job$/i.test(line));
  if (start === -1) return [];
  const after = lines.slice(start + 1);

  let url: string | null = null;
  for (const link of after.join('\n').matchAll(WEB_LINK)) {
    url = hrHubPostUrl(link[0]);
    if (url) break;
  }
  if (!url) return [];

  const body: string[] = [];
  for (const line of after) {
    if (READ_IT.test(line)) break;
    if (line !== '') body.push(line);
  }
  const subjectTitle = /^new job in my feed:\s*(.+)$/i.exec(subject.trim())?.[1]?.trim() ?? '';
  const title = (body.shift() ?? subjectTitle).slice(0, 200);
  if (title.length < 2) return [];
  const description = body.join('\n');
  return [{ url, title, site: 'hrhub', ...(description ? { description } : {}) }];
}

/**
 * Every distinct job in the email, in order. An HR Hub "New job" post gives its one job; otherwise
 * each LinkedIn or Indeed job link in the HTML gives one, with the best title any of its links gave.
 */
export function parseAlertEmail(email: AlertEmail): AlertJob[] {
  const hrHub = parseHrHubEmail(email.text, email.subject);
  if (hrHub.length > 0) return hrHub;
  return parseJobLinks(email.html);
}

function parseJobLinks(html: string): AlertJob[] {
  const jobs = new Map<string, AlertJob>();
  for (const match of html.matchAll(ANCHOR)) {
    const job = canonicalJobUrl(match[1] ?? '');
    if (!job) continue;
    const text = collapseRepeatedTitle(decodeEntities((match[2] ?? '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim());
    const title = text.length >= 3 && text.length <= 200 && !NOT_A_TITLE.test(text) ? text : '';
    const known = jobs.get(job.url);
    if (!known) jobs.set(job.url, { url: job.url, site: job.site, title });
    else if (!known.title && title) known.title = title;
  }
  return [...jobs.values()].filter((job) => job.title !== '');
}
