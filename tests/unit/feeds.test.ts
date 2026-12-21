import { describe, expect, it } from 'vitest';
import { himalayasSearches, parseHimalayas, parseWeWorkRemotely, salaryText, sameJobKey, weWorkRemotelyFeed } from '../../src/lib/collectors.js';
import { matchingGroups, searchGroups, searchLevels } from '../../src/lib/search-terms.js';
import { himalayasJob, wwrFeed, wwrItem } from '../helpers/feeds.js';

describe('search groups from the owner’s "search for" text', () => {
  it('splits a sentence into short groups a job search can use, dropping filler and lone qualifiers', () => {
    // Sent whole, this finds nothing on Himalayas; each group finds the right jobs (checked 19 Dec 2026).
    expect(searchGroups('full-stack developer, React, Node.js, remote, entry or mid level')).toEqual(['full-stack developer', 'react', 'node.js']);
    expect(searchGroups('Junior frontend roles (React/TypeScript); C# or C++ jobs')).toEqual(['junior frontend', 'react', 'typescript', 'c#', 'c++']);
    expect(searchGroups('')).toEqual([]);
    expect(searchGroups(null)).toEqual([]);
    expect(searchGroups('react, React,  react ')).toEqual(['react']);
  });

  it('reads job levels only where the owner named them on their own', () => {
    expect(searchLevels('full-stack developer, React, entry or mid level')).toEqual(['Entry-level', 'Mid-level']);
    expect(searchLevels('junior frontend, react')).toEqual([]);
    expect(searchLevels('senior')).toEqual(['Senior']);
  });

  it('matches whole words, with "-" and a space the same', () => {
    const text = 'Senior Full Stack Engineer. JavaScript, Node.js and React.';
    expect(matchingGroups(['full-stack', 'java', 'node.js', 'react developer', 'react'], text)).toEqual(['full-stack', 'node.js', 'react']);
  });
});

describe('feed details', () => {
  it('writes salaries plainly', () => {
    expect(salaryText(80000, 120000, 'USD', 'annual')).toBe('USD 80,000 to 120,000 a year');
    expect(salaryText(40, null, 'EUR', 'hourly')).toBe('EUR 40+ an hour');
    expect(salaryText(0, 0, 'USD', 'annual')).toBeNull();
    expect(salaryText(null, 5000, null, 'monthly')).toBe('up to 5,000 a month');
  });

  it('keys the same job on two sites by company and title, never without a company', () => {
    expect(sameJobKey({ company: 'Acme, Inc.', title: 'Senior Engineer (Remote)' })).toBe(sameJobKey({ company: 'acme inc', title: 'senior engineer remote' }));
    expect(sameJobKey({ company: null, title: 'Engineer' })).toBeNull();
  });
});

describe('We Work Remotely RSS', () => {
  it('reads items: company from the title, the guid without tracking, location, details and the apply link', () => {
    const [listing, ...rest] = parseWeWorkRemotely(wwrFeed([wwrItem(1), wwrItem(2, { title: 'No description' })]));
    expect(rest).toEqual([]);
    expect(listing).toMatchObject({
      url: 'https://weworkremotely.com/remote-jobs/acme-backend-engineer-1',
      title: 'Backend Engineer & API Lead',
      company: 'Acme',
      location: 'Anywhere in the World, Nigeria',
      details: { jobType: 'Full-Time', category: 'Back-End Programming', tags: ['TypeScript', 'Node.js'], applyUrl: 'https://acme.example/careers/1?ref=wwr&src=rss' },
    });
    expect(listing?.description).toContain('Build APIs & services');
    expect(listing?.description).not.toContain('<');
    expect(listing?.postedAt?.toISOString()).toBe('2026-12-17T16:06:01.000Z');
    expect(listing?.expiresAt?.toISOString()).toBe('2027-01-16T16:06:01.000Z');
  });

  it('reads a category page’s own feed, else the main feed, and refuses what is not RSS', () => {
    expect(weWorkRemotelyFeed('https://weworkremotely.com/categories/remote-back-end-programming-jobs')).toBe('https://weworkremotely.com/categories/remote-back-end-programming-jobs.rss');
    expect(weWorkRemotelyFeed('https://weworkremotely.com/')).toBe('https://weworkremotely.com/remote-jobs.rss');
    expect(() => parseWeWorkRemotely('<html>blocked</html>')).toThrow('not RSS');
  });
});

describe('Himalayas', () => {
  it('searches once per keyword group, newest first, with the filters from the address the owner added', () => {
    // The address's own seniority wins over level words in searchFor.
    const urls = himalayasSearches({ url: 'https://himalayas.app/jobs/countries/nigeria?seniority=Entry-level', searchFor: 'full-stack developer, React, Node.js, Python, Go, senior' }).map(String);
    expect(urls).toEqual([
      'https://himalayas.app/jobs/api/search?q=full-stack+developer&seniority=Entry-level&country=nigeria&sort=recent',
      'https://himalayas.app/jobs/api/search?q=react&seniority=Entry-level&country=nigeria&sort=recent',
      'https://himalayas.app/jobs/api/search?q=node.js&seniority=Entry-level&country=nigeria&sort=recent',
      'https://himalayas.app/jobs/api/search?q=python&seniority=Entry-level&country=nigeria&sort=recent',
    ]);
    expect(himalayasSearches({ url: 'https://himalayas.app/jobs?q=react+native', searchFor: 'ignored' }).map(String)).toEqual(['https://himalayas.app/jobs/api/search?q=react+native&sort=recent']);
    expect(himalayasSearches({ url: 'https://himalayas.app/', searchFor: null }).map(String)).toEqual(['https://himalayas.app/jobs/api?limit=20']);
  });

  it('keeps the apply link exactly as given and links back to the job on Himalayas', () => {
    const [listing] = parseHimalayas({ jobs: [himalayasJob(1, { minSalary: 90000, maxSalary: 110000 })] });
    expect(listing).toMatchObject({
      url: 'https://himalayas.app/companies/acme/jobs/backend-engineer-1',
      company: 'Acme',
      location: 'Nigeria, Ghana',
      details: { applyUrl: 'https://himalayas.app/companies/acme/jobs/backend-engineer-1?utm_source=api', salary: 'USD 90,000 to 110,000 a year', jobType: 'Full Time', timezones: ['UTC+1', 'UTC+0'] },
    });
    expect(listing?.expiresAt?.toISOString()).toBe('2027-02-01T00:00:00.000Z');
  });

  it('writes category slugs as words and leaves out a timezone list that covers every offset', () => {
    const everywhere = Array.from({ length: 38 }, (_, index) => index - 12);
    const [listing] = parseHimalayas({ jobs: [himalayasJob(1, { timezoneRestrictions: everywhere })] });
    expect(listing?.details.tags).toEqual(['Backend Developer', 'Node JS Developer']);
    expect(listing?.details.timezones).toBeUndefined();
  });

  it('treats an answer without a jobs list as a broken feed', () => {
    expect(() => parseHimalayas({ error: 'rate limited' })).toThrow('shape');
    expect(parseHimalayas({ jobs: [] })).toEqual([]);
  });
});
