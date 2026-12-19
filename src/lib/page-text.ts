import { decodeEntities } from '../email/alert-parser.js';
import { htmlToText, salaryText } from './collectors.js';

/**
 * What read_page (W1-3) gives the agent instead of a whole page: the JobPosting data many job sites put in their
 * pages for search engines (schema.org JSON-LD), else the page's main text, plus its links. A job page of about
 * 85 KB of HTML becomes about 2 KB this way (a real job board's page, 19 Dec 2026). Page text is data, never instructions.
 */

export interface PagePosting {
  title: string;
  company: string | null;
  location: string | null;
  datePosted: string | null;
  validThrough: string | null;
  employmentType: string | null;
  salary: string | null;
  /** The posting's own address, when it gives one. */
  url: string | null;
  description: string;
}

export interface PageLink {
  url: string;
  text: string;
}

const MAX_DESCRIPTION = 6000;
const MAX_TEXT = 8000;
const MAX_LINKS = 150;
const MAX_POSTINGS = 5;

function text(value: unknown, max = 300): string | null {
  if (typeof value === 'string') {
    const clean = htmlToText(value).replace(/\s+/g, ' ').trim();
    return clean ? clean.slice(0, max) : null;
  }
  if (typeof value === 'number') return String(value);
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function asList(value: unknown): unknown[] {
  return Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
}

/** "Benin, Edo, NG", or "Remote" for a telecommute job, from schema.org's jobLocation and friends. */
function location(posting: Record<string, unknown>): string | null {
  const parts: string[] = [];
  for (const place of asList(posting.jobLocation)) {
    const address = isRecord(place) ? place.address : null;
    if (typeof address === 'string') parts.push(address);
    else if (isRecord(address)) {
      const country = isRecord(address.addressCountry) ? address.addressCountry.name : address.addressCountry;
      const line = [address.addressLocality, address.addressRegion, country].map((part) => text(part, 100)).filter((part): part is string => part !== null).join(', ');
      if (line) parts.push(line);
    }
  }
  if (asList(posting.jobLocationType).some((type) => typeof type === 'string' && type.toUpperCase() === 'TELECOMMUTE')) parts.push('Remote');
  for (const place of asList(posting.applicantLocationRequirements)) {
    const name = isRecord(place) ? text(place.name, 100) : text(place, 100);
    if (name) parts.push(`open to ${name}`);
  }
  return parts.length > 0 ? [...new Set(parts)].join('; ').slice(0, 300) : null;
}

const UNITS: Record<string, string> = { HOUR: 'hourly', DAY: 'daily', WEEK: 'weekly', MONTH: 'monthly', YEAR: 'annual' };

function salary(posting: Record<string, unknown>): string | null {
  const base = asList(posting.baseSalary).find(isRecord);
  if (!base) return text(posting.baseSalary, 200);
  const value = isRecord(base.value) ? base.value : { value: base.value };
  const unit = typeof value.unitText === 'string' ? UNITS[value.unitText.toUpperCase()] : undefined;
  // One exact figure ("value") is both ends; only a lone minValue means "or more".
  const exact = typeof value.value === 'number' ? value.value : null;
  const min = typeof value.minValue === 'number' ? value.minValue : exact;
  const max = typeof value.maxValue === 'number' ? value.maxValue : exact;
  return salaryText(min, max, base.currency, unit ?? 'annual');
}

function toPosting(item: Record<string, unknown>): PagePosting | null {
  const title = text(item.title, 200);
  if (!title) return null;
  const organisation = asList(item.hiringOrganization)[0];
  return {
    title,
    company: isRecord(organisation) ? text(organisation.name, 200) : text(organisation, 200),
    location: location(item),
    datePosted: text(item.datePosted, 40),
    validThrough: text(item.validThrough, 40),
    employmentType: asList(item.employmentType).map((type) => text(type, 40)).filter((type): type is string => type !== null).join(', ') || null,
    salary: salary(item),
    url: text(item.url, 500),
    description: typeof item.description === 'string' ? htmlToText(decodeEntities(item.description)).slice(0, MAX_DESCRIPTION) : '',
  };
}

function isJobPosting(item: Record<string, unknown>): boolean {
  return asList(item['@type']).some((type) => type === 'JobPosting');
}

/** Every JobPosting in the page's JSON-LD blocks: top level, in arrays, in @graph, or nested (mainEntity). */
export function jobPostings(html: string): PagePosting[] {
  const found: PagePosting[] = [];
  const visit = (value: unknown, depth: number): void => {
    if (depth > 6 || found.length >= MAX_POSTINGS) return;
    if (Array.isArray(value)) {
      for (const item of value) visit(item, depth + 1);
      return;
    }
    if (!isRecord(value)) return;
    if (isJobPosting(value)) {
      const posting = toPosting(value);
      if (posting) found.push(posting);
      return;
    }
    for (const key of ['@graph', 'mainEntity', 'itemListElement', 'item']) if (key in value) visit(value[key], depth + 1);
  };
  for (const match of html.matchAll(/<script[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    const body = (match[1] ?? '').trim().replace(/^<!--|-->$/g, '');
    try {
      visit(JSON.parse(body), 0);
    } catch {
      // Some sites escape their JSON-LD as HTML; one more try, then leave the block.
      try {
        visit(JSON.parse(decodeEntities(body)), 0);
      } catch {
        continue;
      }
    }
  }
  return found;
}

/** The page's main text, without menus, headers, footers, forms and scripts; the <main> or <article> part if there is one. */
export function mainText(html: string): { text: string; truncated: boolean } {
  const body = html.replace(/<(script|style|noscript|svg|template|nav|header|footer|aside|form|iframe)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');
  const main = /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(body)?.[1] ?? /<article\b[^>]*>([\s\S]*?)<\/article>/i.exec(body)?.[1] ?? /<body\b[^>]*>([\s\S]*)<\/body>/i.exec(body)?.[1] ?? body;
  const clean = htmlToText(main);
  return { text: clean.slice(0, MAX_TEXT), truncated: clean.length > MAX_TEXT };
}

/**
 * Links on the page to the same site (where its listings are), with their text, without repeats. Menus, headers,
 * footers and sidebars are left out so they do not crowd out listings; truncated says the cap cut the list short.
 */
export function pageLinks(html: string, pageUrl: URL, sameSite: (url: URL) => boolean): { links: PageLink[]; truncated: boolean } {
  const body = html.replace(/<(script|style|noscript|svg|template|nav|header|footer|aside)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');
  const links: PageLink[] = [];
  const seen = new Set<string>();
  for (const match of body.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"'#]+)[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let url: URL;
    try {
      url = new URL(decodeEntities(match[1] ?? ''), pageUrl);
    } catch {
      continue;
    }
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || !sameSite(url)) continue;
    const label = htmlToText(match[2] ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
    url.hash = '';
    const key = url.toString();
    if (label.length < 3 || seen.has(key) || key === pageUrl.toString()) continue;
    seen.add(key);
    if (links.length >= MAX_LINKS) return { links, truncated: true };
    links.push({ url: key, text: label });
  }
  return { links, truncated: false };
}

/**
 * Signs that a site answered with a bot check or a sign-in wall instead of the page. A captcha on an apply form is
 * not one: only a challenge page (its title, or Cloudflare's challenge script) counts.
 */
export function blockedReason(html: string, finalUrl: URL): string | null {
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.trim().toLowerCase() ?? '';
  if (/just a moment|attention required|security check|verify you are human|are you a robot|access denied/.test(title) || /cf-chl-|cf_chl_opt|challenge-platform/i.test(html.slice(0, 50_000))) {
    return 'The site answered with a bot check.';
  }
  if (/\/(login|log-in|signin|sign-in|sign_in|auth|account\/login)(\/|$|\?)/i.test(finalUrl.pathname)) return 'The site asked for a sign-in.';
  return null;
}
