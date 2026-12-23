import type { ContactFormInput, DocumentKind, Profile, ProfileChange, ProfileData } from '@/schemas/profile.schema';

export const DOCUMENT_KINDS: Record<DocumentKind, string> = { cv: 'CV', cover_letter: 'Cover letter', certificate: 'Certificate', reference: 'Reference letter', other: 'Other document' };
export const DOCUMENT_MAX_BYTES = 10 * 1_048_576;

/** "214 KB" or "1.2 MB". */
export function fileSize(bytes: number): string {
  if (bytes < 1_048_576) return `${String(Math.max(1, Math.round(bytes / 1024)))} KB`;
  return `${(bytes / 1_048_576).toFixed(1)} MB`;
}

export const NEED_WORDS: Record<Profile['missing'][number], string> = { fullName: 'your full name', email: 'your email', experience: "your CV or one job you've had" };

/** "your email, and your CV or one job you've had" */
export function needsText(missing: Profile['missing']): string {
  const words = missing.map((need) => NEED_WORDS[need]);
  return words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')}, and ${words.at(-1) ?? ''}`;
}

/** Only what to call them, or a document, is there so far: the page then offers to have the agent fill it in. */
export function isUnfilled({ profile }: Profile): boolean {
  return Object.entries(profile).every(([field, value]) => field === 'callName' || (Array.isArray(value) ? value.length === 0 : value === null));
}

const isLink = (label: string) => (link: { label: string }) => link.label.trim().toLowerCase() === label.toLowerCase();

export function contactValues(profile: ProfileData): ContactFormInput {
  const linkedin = profile.links.find(isLink('LinkedIn'));
  const website = profile.links.find(isLink('Website'));
  return {
    callName: profile.callName ?? '',
    fullName: profile.fullName ?? '',
    email: profile.email ?? '',
    phone: profile.phone ?? '',
    location: profile.location ?? '',
    linkedin: linkedin?.url ?? '',
    website: website?.url ?? '',
    links: profile.links.filter((link) => link !== linkedin && link !== website),
  };
}

export function contactChanges({ linkedin, website, links, ...fields }: ContactFormInput): Partial<ProfileData> {
  return {
    ...fields,
    links: [...(linkedin ? [{ label: 'LinkedIn', url: linkedin }] : []), ...(website ? [{ label: 'Website', url: website }] : []), ...links.filter((link) => link.url)],
  };
}

const FIELD_WORDS: Record<keyof ProfileData, string> = {
  callName: 'What we call you', fullName: 'Full name', email: 'Email', phone: 'Phone', location: 'Where you live', links: 'Links', about: 'About you',
  work: 'Work history', education: 'Education', skills: 'Skills', certificates: 'Certificates and licences', languages: 'Languages',
};

/** One item of a list, in a few words. */
function itemName(item: unknown): string {
  if (typeof item === 'string') return item;
  if (typeof item !== 'object' || item === null) return '';
  const { role, company, title, name, label } = item as Record<string, unknown>;
  const main = [role, title, name, label].find((value) => typeof value === 'string');
  return [main, company].filter((value) => typeof value === 'string' && value).join(', ');
}

/** What an agent changed, in words: "Phone" and "is now X. It was Y." */
export function changeWords({ field, before, after }: ProfileChange): { what: string; how: string } {
  const what = field in FIELD_WORDS ? FIELD_WORDS[field as keyof ProfileData] : field;
  if (Array.isArray(before) || Array.isArray(after)) {
    const [old, now] = [before, after].map((list): unknown[] => (Array.isArray(list) ? list : []));
    const texts = (list: unknown[] | undefined) => new Set((list ?? []).map((item) => JSON.stringify(item)));
    const [had, has] = [texts(old), texts(now)];
    const names = (list: unknown[] | undefined, other: Set<string>) => (list ?? []).filter((item) => !other.has(JSON.stringify(item))).map(itemName).filter(Boolean);
    const [added, removed] = [names(now, had), names(old, has)];
    const edited = added.filter((name) => removed.includes(name));
    const parts = [
      [added.filter((name) => !edited.includes(name)), 'Added'],
      [removed.filter((name) => !edited.includes(name)), 'Removed'],
      [edited, 'Changed'],
    ] as const;
    return { what, how: parts.filter(([list]) => list.length > 0).map(([list, word]) => `${word}: ${list.join('; ')}.`).join(' ') || 'The order changed.' };
  }
  if (after === null || after === undefined) return { what, how: `was removed. It was ${String(before)}.` };
  return { what, how: `is now ${String(after)}.${before === null || before === undefined ? '' : ` It was ${String(before)}.`}` };
}
