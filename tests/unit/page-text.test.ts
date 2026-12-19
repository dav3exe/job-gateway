import { describe, expect, it } from 'vitest';
import { blockedReason, jobPostings, mainText, pageLinks } from '../../src/lib/page-text.js';
import { CHALLENGE, jobPage, listPage, POSTING } from '../helpers/pages.js';

const EXPECTED = {
  title: 'Frontend Developer',
  company: 'Acme Ltd',
  location: 'Ikeja, Lagos, NG',
  datePosted: '2026-11-30T15:00:13+00:00',
  validThrough: '2026-12-30T23:59:59+00:00',
  employmentType: 'FULL_TIME',
  salary: 'NGN 300,000 to 450,000 a month',
};

describe('job data in a page', () => {
  it('reads a JobPosting into a few fields, with its description as plain text', () => {
    const [posting] = jobPostings(jobPage());
    expect(posting).toMatchObject(EXPECTED);
    expect(posting?.description).toBe('Build & ship React apps.\n- 2+ years');
  });

  it('finds postings in arrays, @graph and nested entities, and skips broken blocks', () => {
    for (const shape of [[{ '@type': 'Organization', name: 'Acme' }, POSTING], { '@graph': [{ '@type': 'WebPage' }, POSTING] }, { '@type': 'WebPage', mainEntity: POSTING }]) {
      expect(jobPostings(jobPage(shape))).toHaveLength(1);
    }
    expect(jobPostings('<script type="application/ld+json">{not json</script>')).toEqual([]);
    expect(jobPostings(jobPage({ '@type': 'Organization', name: 'Acme' }))).toEqual([]);
  });

  it('says Remote for a telecommute job and where applicants may be', () => {
    const [posting] = jobPostings(jobPage({ ...POSTING, jobLocation: undefined, jobLocationType: 'TELECOMMUTE', applicantLocationRequirements: { '@type': 'Country', name: 'Nigeria' } }));
    expect(posting?.location).toBe('Remote; open to Nigeria');
  });

  it('gives a day rate as a day', () => {
    const [posting] = jobPostings(jobPage({ ...POSTING, baseSalary: { currency: 'USD', value: { value: 400, unitText: 'DAY' } } }));
    expect(posting?.salary).toBe('USD 400 a day');
  });
});

describe('page text and links', () => {
  it('keeps the main part, without menus, headers and footers, and caps it', () => {
    const { text } = mainText(jobPage());
    expect(text).toContain('Lots of page text');
    expect(text).not.toMatch(/About us|Site header|Copyright/);
    const long = mainText(`<main>${'<p>Requirements and more.</p>'.repeat(1000)}</main>`);
    expect(long.text.length).toBe(8000);
    expect(long.truncated).toBe(true);
  });

  const site = (url: URL) => url.hostname.replace(/^www\./, '') === 'example.ng';
  it('lists links to the same site with their text, once each, leaving out menus and footers', () => {
    const page = new URL('https://www.example.ng/jobs');
    const { links, truncated } = pageLinks(listPage(['/job/a', '/job/b', '/job/a#apply']), page, site);
    expect(links.map((link) => link.url)).toEqual(['https://www.example.ng/job/a', 'https://www.example.ng/job/b', 'https://www.example.ng/jobs/next']);
    expect(links[0]?.text).toBe('Developer job 1');
    expect(truncated).toBe(false);
  });

  it('says when a page has more links than it sends', () => {
    const paths = Array.from({ length: 151 }, (_, n) => `/job/${String(n)}`);
    const { links, truncated } = pageLinks(listPage(paths), new URL('https://example.ng/jobs'), site);
    expect(links).toHaveLength(150);
    expect(truncated).toBe(true);
  });

  it('tells a bot check or sign-in wall from a page, without counting an apply form’s captcha', () => {
    expect(blockedReason(CHALLENGE, new URL('https://example.ng/job/a'))).toContain('bot check');
    expect(blockedReason('<html><body>Sign in</body></html>', new URL('https://example.ng/account/login?next=/job/a'))).toContain('sign-in');
    expect(blockedReason('<html><head><title>Apply</title></head><body><div class="g-recaptcha"></div></body></html>', new URL('https://example.ng/job/a'))).toBeNull();
  });
});
