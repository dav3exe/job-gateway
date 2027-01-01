/**
 * Whether an email may be an employer's reply to an application (milestone O1-d). Everything here is pure: the inbox
 * is searched in src/email/email-reply.service.ts, and the agent decides what a match means.
 */

/** An application or outreach the owner may still hear back about. */
export interface ExpectedReply {
  jobId: string;
  company: string;
  title: string | null;
  appliedAt: Date;
  /** Exact addresses a reply may come from: where the application was sent, or what the agent looked up. */
  addresses: string[];
  /** The company's own web domains. */
  domains: string[];
  /** Other names it goes by, from the agent. */
  otherNames: string[];
}

export interface MailHead {
  fromName: string;
  fromAddress: string;
  subject: string;
  date: Date;
  /** Sent to a list (it has a List-Unsubscribe header), like newsletters and many automatic emails. */
  bulk: boolean;
}

/** Services companies hire through: the reply comes from the service, and names the company. */
const HIRING_SYSTEMS = [
  'greenhouse.io', 'greenhouse-mail.io', 'lever.co', 'myworkday.com', 'myworkdayjobs.com', 'workday.com', 'ashbyhq.com',
  'smartrecruiters.com', 'workable.com', 'workablemail.com', 'icims.com', 'jobvite.com', 'bamboohr.com', 'breezy.hr',
  'recruitee.com', 'teamtailor.com', 'teamtailor-mail.com', 'applytojob.com', 'jazz.co', 'jazzhr.com', 'taleo.net',
  'oraclecloud.com', 'successfactors.com', 'successfactors.eu', 'personio.com', 'personio.de', 'pinpointhq.com', 'rippling.com',
  'paylocity.com', 'ultipro.com', 'ukg.com', 'adp.com', 'paycomonline.net', 'dayforce.com', 'dayforcehcm.com',
  'phenompeople.com', 'avature.net', 'eightfold.ai', 'gem.com', 'hirevue.com', 'testgorilla.com', 'hackerrank.com', 'codility.com',
  'indeed.com', 'indeedemail.com', 'linkedin.com', 'ziprecruiter.com', 'glassdoor.com', 'wellfound.com', 'dice.com', 'monster.com',
] as const;

/** Job boards among them write about far more than answers, so their emails are only opened when they name a company. */
const JOB_BOARDS = new Set<string>(['indeed.com', 'indeedemail.com', 'linkedin.com', 'ziprecruiter.com', 'glassdoor.com', 'wellfound.com', 'dice.com', 'monster.com']);
const HIRING_SERVICES = HIRING_SYSTEMS.filter((system) => !JOB_BOARDS.has(system));

/** Words in a sender's name that say nothing about which company it is, with the services' own names. */
const GENERIC_SENDER = new Set([
  'the', 'hiring', 'team', 'talent', 'acquisition', 'recruiting', 'recruitment', 'recruiter', 'careers', 'career', 'jobs', 'job', 'hr', 'human', 'resources', 'people',
  'no', 'reply', 'noreply', 'do', 'not', 'donotreply', 'notifications', 'notification', 'support', 'application', 'applications', 'apply', 'candidate', 'candidates', 'mail', 'email',
  ...HIRING_SYSTEMS.map((system) => system.split('.')[0]?.split('-')[0] ?? ''),
]);

/** Addresses anyone can have, and sites that are never the company's own: no clue about who is writing. */
const SHARED_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'ymail.com', 'rocketmail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'icloud.com',
  'me.com', 'mac.com', 'aol.com', 'proton.me', 'protonmail.com', 'gmx.com', 'gmx.de', 'mail.com', 'zoho.com', 'yandex.com',
  'google.com', 'forms.gle', 'goo.gl', 'bit.ly', 'lnkd.in', 'tinyurl.com', 'linktr.ee', 'notion.site', 'notion.so', 'airtable.com',
  'typeform.com', 'jotform.com', 'calendly.com', 'x.com', 'twitter.com', 't.co', 't.me', 'telegram.me', 'wa.me', 'whatsapp.com', 'facebook.com',
  'instagram.com', 'discord.gg', 'discord.com', 'github.com', 'medium.com', 'youtube.com', 'remoteok.com', 'weworkremotely.com',
  'workingnomads.com', 'himalayas.app', 'simplyhired.com', 'careerbuilder.com', 'flexjobs.com', 'jooble.org', 'talent.com', 'jobberman.com',
]);

/** Second parts of country domains (company.co.uk), where the company's own name is one part further left. */
const COUNTRY_SECOND = new Set(['co', 'com', 'org', 'net', 'gov', 'ac', 'edu', 'gc', 'on', 'qc', 'bc', 'ab']);
const LEGAL_ENDINGS = new Set(['inc', 'incorporated', 'llc', 'llp', 'lp', 'ltd', 'limited', 'plc', 'corp', 'corporation', 'co', 'company', 'gmbh', 'ag', 'sa', 'bv', 'pty', 'srl', 'oy', 'ab', 'as']);

/** Words an answer to an application uses. An email that only names the company needs one of these, or the job's title. */
const APPLICATION_WORDS =
  /\b(?:your (?:\w+ )?application|application (?:for|to|with|status|update|received)|you applied|(?:for|after) applying|applying (?:to|for|at|with)|your interest in|interview|candidates?|candidacy|applicants?|offer letter|offer of employment|job offer|pleased to offer|next steps?|moving forward|move forward|not (?:been )?(?:selected|successful|proceed)|other candidates|hiring (?:team|manager|process)|talent (?:team|acquisition)|recruit(?:er|ers|ing|ment)|assessment|phone screen)\b/i;
/** Alerts that advertise jobs, not answers to an application. */
const JOB_ADVERT =
  /\bjob alerts?\b|\bjobs? (?:for you|you (?:may|might)|near you|matching|that match)|\bnew jobs?\b|\b(?:is|are) hiring\b|\bhiring now\b|\brecommended (?:jobs?|for you)\b|\bapply now\b|\bjobs? at\b/i;
/** Sign-in codes and account emails. They are never offered to the agent, so a code never leaves this computer. */
const ACCOUNT_MAIL =
  /\b(?:verification|security|confirmation|access|sign-?in|log-?in|one-?time|single-?use|2fa) (?:pass)?codes?\b|\bpasscode\b|\botp\b|\bverify your\b|\bconfirm your (?:email|account|e-mail)|\b(?:reset|change|forgot(?:ten)?) (?:your )?password\b|\bpassword (?:reset|changed?)\b|\bactivate your account\b|\bmagic link\b/i;

/** The words as written, without accents or punctuation. */
const wordsOf = (text: string): string[] => text.normalize('NFKD').replace(/\p{M}/gu, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Lower-case without accents or punctuation, one space between words. */
export const plainWords = (text: string): string => wordsOf(text).join(' ').toLowerCase();

const squashed = (name: string): string => plainWords(name).replaceAll(' ', '');
/** A shorter name is too easily something else once its spaces are gone. */
const MIN_SQUASHED = 4;

const hasPhrase = (text: string, phrase: string): boolean => phrase !== '' && ` ${plainWords(text)} `.includes(` ${phrase} `);

/** "Acme", "ACME" and "eBay" are written like names, "board" is not. */
const isCapitalised = (word: string | undefined): boolean => word !== undefined && /^\P{Ll}|\p{Lu}/u.test(word);

/**
 * Whether whole neighbouring words, put together, are this name without its spaces: "AcmeLabs" for Acme Labs, and the
 * other way round. In a sentence they must be written like a name, so "welcome on board" is not the company Onboard.
 */
function hasJoined(text: string, name: string, inSentence: boolean): boolean {
  const target = name.replaceAll(' ', '');
  if (target.length < MIN_SQUASHED) return false;
  const words = wordsOf(text);
  return words.some((first, start) => {
    let joined = '';
    for (let end = start; end < words.length && joined.length < target.length; end += 1) {
      joined += (words[end] ?? '').toLowerCase();
      if (joined === target) return !inSentence || (isCapitalised(first) && isCapitalised(words[end]));
    }
    return false;
  });
}

/** The name without "Inc", "Ltd" and the like, as written: "Acme Widgets, Inc." is "Acme Widgets". */
export function coreName(name: string): string {
  const parts = name.trim().split(/\s+/);
  while (parts.length > 1 && LEGAL_ENDINGS.has(plainWords(parts.at(-1) ?? '').replaceAll(' ', ''))) parts.pop();
  return parts.join(' ').replace(/[\s,.;:&-]+$/, '');
}

/** The domain a person registers: "careers.acme.co.uk" is "acme.co.uk". Null when it is not a web domain. */
export function ownDomain(host: string): string | null {
  const parts = host.trim().toLowerCase().replace(/\.$/, '').split('.');
  if (parts.length < 2 || !parts.every((part) => /^[a-z0-9-]+$/.test(part)) || /^\d+$/.test(parts.at(-1) ?? '')) return null;
  const country = parts.length > 2 && (parts.at(-1) ?? '').length === 2 && COUNTRY_SECOND.has(parts.at(-2) ?? '');
  return parts.slice(country ? -3 : -2).join('.');
}

const isWithin = (domain: string, parent: string): boolean => domain === parent || domain.endsWith(`.${parent}`);
export const isHiringSystem = (domain: string): boolean => HIRING_SYSTEMS.some((system) => isWithin(domain, system));
export const isHiringService = (domain: string): boolean => HIRING_SERVICES.some((service) => isWithin(domain, service));
export const domainOf = (address: string): string => address.slice(address.lastIndexOf('@') + 1).toLowerCase();

/** The company's own domain behind a link or an email address, or null when it is a shared site or a hiring system. */
export function companyDomain(linkOrAddress: string): string | null {
  let host: string;
  if (/^https?:\/\//i.test(linkOrAddress)) {
    try {
      host = new URL(linkOrAddress).hostname;
    } catch {
      return null;
    }
  } else host = linkOrAddress.includes('@') ? domainOf(linkOrAddress) : linkOrAddress;
  const own = ownDomain(host);
  return own && !SHARED_DOMAINS.has(own) && !isHiringSystem(own) ? own : null;
}

const namesOf = (job: ExpectedReply): string[] => [job.company, ...job.otherNames].map(coreName).filter((name) => plainWords(name).length > 1);

/** What to ask the mail server for: emails whose sender or subject has one of these. */
export interface MailTerms {
  from: string[];
  subject: string[];
}

/** The name as saved, with its words apart (AcmeLabs is "Acme Labs") and with them together: mail servers look for the exact letters. */
function spellingsOf(name: string): string[] {
  const apart = name.replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
  const together = squashed(name);
  return [name, apart, ...(together.length >= MIN_SQUASHED ? [together] : [])];
}

/** Mail servers ignore case, so each term is asked for once. */
const distinct = (terms: readonly string[]): string[] => [...new Map(terms.map((term) => [term.toLowerCase(), term])).values()];

export function headTerms(jobs: readonly ExpectedReply[]): MailTerms {
  const names = nameTerms(jobs);
  return { from: distinct([...jobs.flatMap((job) => [...job.addresses, ...job.domains]), ...names]), subject: names };
}

/** The names to look for inside emails from hiring systems. */
export const nameTerms = (jobs: readonly ExpectedReply[]): string[] => distinct(jobs.flatMap(namesOf).flatMap(spellingsOf));
export const hiringSystemTerms = (): readonly string[] => HIRING_SYSTEMS;
export const hiringServiceTerms = (): readonly string[] => HIRING_SERVICES;

const DAY_MS = 86_400_000;

export type ReplyMatch = 'yes' | 'no' | 'needs_text';

/** Never worth reading, whoever it is about: sign-in codes, account emails and job adverts. */
export const isOtherMail = (head: MailHead): boolean => ACCOUNT_MAIL.test(head.subject) || (JOB_ADVERT.test(head.subject) && !APPLICATION_WORDS.test(head.subject));

/** An email from a hiring service that reads like an answer to some application, whoever it is about. */
export const looksLikeAnswer = (head: MailHead, text: string): boolean => isHiringService(domainOf(head.fromAddress)) && !isOtherMail(head) && APPLICATION_WORDS.test(`${head.subject}\n${text}`);

/**
 * What to remember about who sent an email, so the company's next one is found by itself: the exact address, or for a
 * hiring system (whose address every company shares) the name it writes under. Null when that name could be anyone's.
 */
export function senderClue(fromName: string | null, fromAddress: string | null): string | null {
  if (!fromAddress) return null;
  if (!isHiringSystem(domainOf(fromAddress))) return fromAddress.toLowerCase();
  const name = (fromName ?? '').trim();
  const words = plainWords(name).split(' ');
  return squashed(name).length >= MIN_SQUASHED && !name.includes('@') && !GENERIC_SENDER.has(squashed(name)) && words.some((word) => !GENERIC_SENDER.has(word)) ? name : null;
}

/**
 * Whether this email may be about this application. needs_text: the sender and subject are not enough, so call it
 * again with the email's text.
 */
export function matchReply(head: MailHead, job: ExpectedReply, text?: string): ReplyMatch {
  // A day of slack: an application is often marked applied a while after it went out.
  if (head.date.getTime() < job.appliedAt.getTime() - DAY_MS || isOtherMail(head)) return 'no';
  const address = head.fromAddress.toLowerCase();
  if (job.addresses.includes(address)) return 'yes';

  const domain = domainOf(address);
  const names = namesOf(job).map(plainWords);
  const system = isHiringSystem(domain);
  const headText = `${head.fromName}\n${head.subject}`;
  const named = names.find((name) => hasPhrase(headText, name));
  const joined = names.some((name) => hasJoined(head.fromName, name, false) || hasJoined(head.subject, name, true));
  const title = job.title ? plainWords(job.title) : '';
  const about = (value: string) => APPLICATION_WORDS.test(value) || hasPhrase(value, title);
  const orText = (test: (value: string) => boolean): ReplyMatch => (text === undefined ? 'needs_text' : test(text) ? 'yes' : 'no');

  if (system) {
    const inHead = named !== undefined || joined;
    if (inHead && about(head.subject)) return 'yes';
    return orText((value) => (inHead || names.some((name) => hasPhrase(value, name) || hasJoined(value, name, true))) && about(`${head.subject}\n${value}`));
  }
  // The company's own domain, or one that is exactly its name (acmewidgets.com for Acme Widgets).
  const label = (ownDomain(domain) ?? '').split('.')[0] ?? '';
  const own = job.domains.some((known) => isWithin(domain, known)) || (label.length > 3 && names.some((name) => name.replaceAll(' ', '') === label.replaceAll('-', '')));
  if (own) return head.bulk && !about(head.subject) ? orText(about) : 'yes';
  if (!named && !joined) return 'no';
  // Only the name, from an address that says nothing: one word, or words put together, may be an everyday word, and
  // lists mention companies.
  if ((!named?.includes(' ') || head.bulk) && !about(head.subject)) return orText(about);
  return 'yes';
}
