import { describe, expect, it } from 'vitest';
import { isAllowed, parseRobots, robotsFromAnswer } from '../../src/lib/robots.js';

/** Lines in the shape of two real job boards' robots.txt files (read 19 Dec 2026), trimmed. */
const BOARD_A = `User-agent: *

Disallow: /admin/
Disallow: /api/
Disallow: /job/
Disallow: /*q=*
Disallow: /*page=*
Disallow: /discover/page

Allow: /account/login
Allow: *page=2$
Allow: *page=2&`;

const BOARD_B = `User-agent: *
Disallow: /search/jobs?*
Disallow: /*?
Disallow: /login
Disallow: /apply-now/

Sitemap: https://www.board-b.example/sitemapindex.xml`;

describe('robots.txt', () => {
  it('keeps the gateway off a board’s job pages, and follows its longest-match rules', () => {
    const rules = parseRobots(BOARD_A);
    expect(isAllowed(rules, '/job/frontend-developer-abc')).toBe(false);
    expect(isAllowed(rules, '/jobs/software-data')).toBe(true);
    expect(isAllowed(rules, '/jobs?q=react')).toBe(false);
    expect(isAllowed(rules, '/jobs?page=3')).toBe(false);
    // "*page=2$" and "*page=2&" are as long as "/*page=*": Allow wins the tie, so page 2 only.
    expect(isAllowed(rules, '/jobs?page=2')).toBe(true);
    expect(isAllowed(rules, '/jobs?page=2&type=remote')).toBe(true);
    expect(isAllowed(rules, '/jobs?page=20')).toBe(false);
  });

  it('lets the gateway read another board’s plain job pages but nothing with a query', () => {
    const rules = parseRobots(BOARD_B);
    expect(isAllowed(rules, '/job/administrator-example-company')).toBe(true);
    expect(isAllowed(rules, '/jobs-by-field/information-technology')).toBe(true);
    expect(isAllowed(rules, '/jobs-by-field/information-technology?page=2')).toBe(false);
    expect(isAllowed(rules, '/login')).toBe(false);
  });

  it('uses only the "*" group, merges every "*" group, and lets Allow win a tie', () => {
    const rules = parseRobots(`User-agent: GPTBot
Disallow: /

User-agent: Bingbot
User-agent: *
Disallow: /private
Allow: /private

User-agent: *
Disallow: /drafts$`);
    expect(isAllowed(rules, '/jobs')).toBe(true);
    expect(isAllowed(rules, '/private/page')).toBe(true);
    expect(isAllowed(rules, '/drafts')).toBe(false);
    expect(isAllowed(rules, '/drafts/1')).toBe(true);
    expect(isAllowed(parseRobots('User-agent: *\nDisallow:\n'), '/anything')).toBe(true);
  });

  it('reads nothing when the site refuses, fails or limits its robots.txt; everything when it has none', () => {
    for (const status of [401, 403, 429, 500, 503]) expect(isAllowed(robotsFromAnswer(status, ''), '/')).toBe(false);
    expect(isAllowed(robotsFromAnswer(404, ''), '/job/x')).toBe(true);
    expect(isAllowed(robotsFromAnswer(200, 'User-agent: *\nDisallow: /'), '/')).toBe(false);
  });

  it('matches "*" and "$" rules, and a rule full of "*" does not stall on a long path', () => {
    const rules = parseRobots('User-agent: *\nDisallow: /*.pdf$\nDisallow: /a*b*c\nDisallow: /x$y');
    expect(isAllowed(rules, '/files/cv.pdf')).toBe(false);
    expect(isAllowed(rules, '/files/cv.pdf?download=1')).toBe(true);
    expect(isAllowed(rules, '/a-c-b-c')).toBe(false);
    expect(isAllowed(rules, '/a-c-b')).toBe(true);
    expect(isAllowed(rules, '/x$y')).toBe(false);

    const slow = parseRobots(`User-agent: *\nDisallow: /${'a*'.repeat(30)}b`);
    const started = performance.now();
    expect(isAllowed(slow, `/${'a'.repeat(5_000)}`)).toBe(true);
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});
