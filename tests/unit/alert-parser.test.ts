import { describe, expect, it } from 'vitest';
import { canonicalJobUrl, parseAlertEmail } from '../../src/email/alert-parser.js';

/** Synthetic alert markup shaped like typical alert emails; no real email content. */
const LINKEDIN = `
  <table><tr><td>
    <a href="https://www.linkedin.com/comm/jobs/view/3901234567/?trackingId=abc&amp;refId=x"><img src="logo.png"></a>
    <a href="https://www.linkedin.com/comm/jobs/view/3901234567/?trackingId=abc">Backend Engineer (Node.js)</a>
    <a href="https://www.linkedin.com/comm/jobs/view/3901234567/">View job</a>
    <a href="https://www.linkedin.com/comm/jobs/view/3907654321/"><span>Full Stack Developer</span></a>
    <a href="https://www.linkedin.com/comm/jobs/search?keywords=node">See all jobs</a>
    <a href="https://www.linkedin.com/comm/psettings/email-unsubscribe">Unsubscribe</a>
  </td></tr></table>`;

describe('canonicalJobUrl', () => {
  it.each([
    ['https://www.linkedin.com/comm/jobs/view/3901234567/?trackingId=abc', 'https://www.linkedin.com/jobs/view/3901234567'],
    ['https://ng.linkedin.com/jobs/view/123', 'https://www.linkedin.com/jobs/view/123'],
    ['https://ng.indeed.com/rc/clk?jk=a1b2c3d4&amp;from=ja', 'https://ng.indeed.com/viewjob?jk=a1b2c3d4'],
    ['https://www.indeed.com/viewjob?jk=ff00aa', 'https://www.indeed.com/viewjob?jk=ff00aa'],
  ])('maps %s to its job page', (href, url) => {
    expect(canonicalJobUrl(href)?.url).toBe(url);
  });

  it.each([
    'https://www.linkedin.com/comm/jobs/search?keywords=node',
    'https://linkedin.com.evil.example/jobs/view/1',
    'https://www.indeed.com/jobs?q=node',
    'javascript:alert(1)',
  ])('ignores %s', (href) => {
    expect(canonicalJobUrl(href)).toBeNull();
  });
});

describe('parseAlertEmail', () => {
  it('lists each job once with its real title and skips button links', () => {
    expect(parseAlertEmail(LINKEDIN)).toEqual([
      { url: 'https://www.linkedin.com/jobs/view/3901234567', site: 'linkedin', title: 'Backend Engineer (Node.js)' },
      { url: 'https://www.linkedin.com/jobs/view/3907654321', site: 'linkedin', title: 'Full Stack Developer' },
    ]);
  });

  it('returns nothing for an email without job links', () => {
    expect(parseAlertEmail('<p>Your weekly summary</p><a href="https://example.com">Home</a>')).toEqual([]);
  });
});
