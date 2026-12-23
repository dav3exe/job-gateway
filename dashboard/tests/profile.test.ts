import { describe, expect, it } from 'vitest';
import { changeWords, contactChanges, contactValues, fileSize, isUnfilled, needsText } from '@/lib/profile';
import { contactFormSchema, profileSchema, type ProfileChange, type ProfileData } from '@/schemas/profile.schema';

const EMPTY: ProfileData = { callName: null, fullName: null, email: null, phone: null, location: null, links: [], about: null, work: [], education: [], skills: [], certificates: [], languages: [] };
const profile = (data: Partial<ProfileData> = {}, documents: unknown[] = []) =>
  profileSchema.parse({ profile: { ...EMPTY, ...data }, documents, missing: ['email'], needsCheck: false, done: false });
const change = (over: Partial<ProfileChange>): ProfileChange => ({ id: 'c1', field: 'phone', before: null, after: null, ownerSaid: null, agentName: null, at: '2026-12-23T10:00:00Z', undone: false, ...over });

describe('what the profile needs', () => {
  it('is said in one sentence', () => {
    expect(needsText(['email'])).toBe('your email');
    expect(needsText(['email', 'experience'])).toBe("your email, and your CV or one job you've had");
    expect(needsText(['fullName', 'email', 'experience'])).toBe("your full name, your email, and your CV or one job you've had");
  });

  it('counts as not filled in with only a name to be called by, or a CV', () => {
    const cv = { id: 'd1', kind: 'cv', fileName: 'CV.pdf', bytes: 1, isMain: true, createdAt: '2026-12-23T10:00:00Z' };
    expect(isUnfilled(profile({ callName: 'Sam' }, [cv]))).toBe(true);
    expect(isUnfilled(profile({ phone: '1' }))).toBe(false);
    expect(isUnfilled(profile({ skills: ['Triage'] }))).toBe(false);
  });
});

describe('the contact form', () => {
  it('shows LinkedIn and Website as their own fields and gives the same links back', () => {
    const links = [{ label: 'LinkedIn', url: 'l' }, { label: 'Website', url: 'w' }, { label: 'Portfolio', url: 'p' }];
    const values = contactValues({ ...EMPTY, fullName: 'Sam Rivera', links });
    expect(values).toMatchObject({ fullName: 'Sam Rivera', phone: '', linkedin: 'l', website: 'w', links: [{ label: 'Portfolio', url: 'p' }] });
    expect(contactChanges(values).links).toEqual(links);
    expect(contactChanges({ ...values, linkedin: '' }).links).toEqual(links.slice(1));
  });

  it('allows everything to be empty, and checks the email and half-filled links', () => {
    const values = contactValues(EMPTY);
    const problems = (over: object) => contactFormSchema.safeParse({ ...values, ...over }).error?.issues.map((issue) => issue.path.join('.')) ?? [];
    expect(problems({})).toEqual([]);
    expect(problems({ email: 'nope' })).toEqual(['email']);
    expect(problems({ links: [{ label: '', url: 'x' }, { label: 'Portfolio', url: '' }, { label: '', url: '' }] })).toEqual(['links.0.label', 'links.1.url']);
  });
});

describe('changeWords', () => {
  it('says what a field is and was', () => {
    expect(changeWords(change({ before: '1', after: '2' }))).toEqual({ what: 'Phone', how: 'is now 2. It was 1.' });
    expect(changeWords(change({ after: '2' })).how).toBe('is now 2.');
    expect(changeWords(change({ before: '1' })).how).toBe('was removed. It was 1.');
  });

  it('says what was added, removed and changed in a list', () => {
    expect(changeWords(change({ field: 'skills', before: ['A', 'B'], after: ['B', 'C'] }))).toEqual({ what: 'Skills', how: 'Added: C. Removed: A.' });
    const job = { role: 'Nurse', company: 'Maple Grove', dates: '2020', details: null };
    expect(changeWords(change({ field: 'work', before: [job], after: [{ ...job, dates: '2021' }] })).how).toBe('Changed: Nurse, Maple Grove.');
    expect(changeWords(change({ field: 'skills', before: ['A', 'B'], after: ['B', 'A'] })).how).toBe('The order changed.');
  });
});

it('gives file sizes people can read', () => {
  expect([10, 214_000, 1_258_291].map(fileSize)).toEqual(['1 KB', '209 KB', '1.2 MB']);
});
