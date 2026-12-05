/**
 * Turns a job alert email (LinkedIn, Indeed) into job listings by plain pattern matching: each link
 * to a single job becomes one listing, titled by the link's text. No AI is involved.
 * Not yet checked against real alert emails: the link patterns are the sites' public job URLs.
 */

export interface AlertJob {
  url: string;
  title: string;
  site: 'linkedin' | 'indeed';
}

const ANCHOR = /<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
/** Link texts that are buttons, not job titles. */
const NOT_A_TITLE = /^(view( job)?|apply( now)?|see (all|more)( jobs)?|easy apply|save|unsubscribe|learn more|jobs?)$/i;

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ');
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

/** Every distinct job in the email's HTML, in order, with the best title any of its links gave. */
export function parseAlertEmail(html: string): AlertJob[] {
  const jobs = new Map<string, AlertJob>();
  for (const match of html.matchAll(ANCHOR)) {
    const job = canonicalJobUrl(match[1] ?? '');
    if (!job) continue;
    const text = decodeEntities((match[2] ?? '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    const title = text.length >= 3 && text.length <= 200 && !NOT_A_TITLE.test(text) ? text : '';
    const known = jobs.get(job.url);
    if (!known) jobs.set(job.url, { url: job.url, site: job.site, title });
    else if (!known.title && title) known.title = title;
  }
  return [...jobs.values()].filter((job) => job.title !== '');
}
