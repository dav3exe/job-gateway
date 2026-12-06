import { describe, expect, it } from 'vitest';
import { canonicalJobUrl, collapseRepeatedTitle, decodeEntities, hrHubPostUrl, parseAlertEmail } from '../../src/email/alert-parser.js';
import { normalizeWebUrl } from '../../src/lib/url.js';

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
    expect(parseAlertEmail({ html: LINKEDIN, text: '', subject: '' })).toEqual([
      { url: 'https://www.linkedin.com/jobs/view/3901234567', site: 'linkedin', title: 'Backend Engineer (Node.js)' },
      { url: 'https://www.linkedin.com/jobs/view/3907654321', site: 'linkedin', title: 'Full Stack Developer' },
    ]);
  });

  it('returns nothing for an email without job links', () => {
    expect(parseAlertEmail({ html: '<p>Your weekly summary</p><a href="https://example.com">Home</a>', text: 'Your weekly summary', subject: '' })).toEqual([]);
  });
});

/** Synthetic HR Hub emails, plain-text part, shaped like the real "New job in My Feed" mail. */
const POST = '3f2a9c1e-7b4d-4e8a-9c61-0d5e2f8a1b7c';
const UNSUBSCRIBE = 'https://abcdefgh.supabase.co/functions/v1/unsubscribe?token=xyz';

function hrHubText(kind: string, title: string, paragraph: string): string {
  return [
    'THE HR HUB CAREERS',
    '',
    'Hi Tolulope,',
    '',
    'The team posted in My Feed.',
    '',
    kind,
    '',
    title,
    '',
    paragraph,
    '',
    `Read it in My Feed https://careers.thehrhub.com.ng/feed?post=${POST}`,
    '',
    `Unsubscribe ${UNSUBSCRIBE}`,
  ].join('\n');
}

const JOB_TITLE = 'SV-NED Group Graduate Recruitment Programme 2026/2027';
const JOB_PARAGRAPH = 'SV-NED Group is hiring graduates into its two year programme. Applications close on 20 December 2026.';

describe('parseAlertEmail: The HR Hub', () => {
  it('gives exactly one job with the feed post url, title and description', () => {
    const jobs = parseAlertEmail({ html: '', text: hrHubText('New job', JOB_TITLE, JOB_PARAGRAPH), subject: `New job in My Feed: ${JOB_TITLE}` });
    expect(jobs).toEqual([
      { url: `https://careers.thehrhub.com.ng/feed?post=${POST}`, site: 'hrhub', title: JOB_TITLE, description: JOB_PARAGRAPH },
    ]);
  });

  it('reads the title from the body when the subject is the general one', () => {
    const jobs = parseAlertEmail({
      html: '',
      text: hrHubText('New job', 'Junior Backend Developer', JOB_PARAGRAPH),
      subject: 'Hi Tolulope, a new job on My Feed may be an opportunity for you',
    });
    expect(jobs.map((job) => job.title)).toEqual(['Junior Backend Developer']);
  });

  it('falls back to the subject for the title when the body has none', () => {
    const text = ['New job', '', `Read it in My Feed https://careers.thehrhub.com.ng/feed?post=${POST}`].join('\n');
    const jobs = parseAlertEmail({ html: '', text, subject: `New job in My Feed: ${JOB_TITLE}` });
    expect(jobs).toEqual([{ url: `https://careers.thehrhub.com.ng/feed?post=${POST}`, site: 'hrhub', title: JOB_TITLE }]);
  });

  it('gives nothing for a feed update post', () => {
    const text = hrHubText('New update', 'Office hours this Friday', 'Join us for open office hours with the careers team this Friday.');
    expect(parseAlertEmail({ html: '', text, subject: 'New update in My Feed: Office hours this Friday' })).toEqual([]);
  });

  it('gives nothing for a message notification', () => {
    const text = ['THE HR HUB CAREERS', '', 'Hi Tolulope,', '', 'You have a new message from The HR Hub.', '', 'Open it at https://careers.thehrhub.com.ng/messages', '', `Unsubscribe ${UNSUBSCRIBE}`].join('\n');
    expect(parseAlertEmail({ html: '', text, subject: 'You have a new message from The HR Hub' })).toEqual([]);
  });

  it('gives nothing for bootcamp mail', () => {
    const text = ['Hi Tolulope,', '', 'Your Cohort 4 certificate is ready to download.', '', 'https://careers.thehrhub.com.ng/certificates', '', `Unsubscribe ${UNSUBSCRIBE}`].join('\n');
    expect(parseAlertEmail({ html: '', text, subject: 'TSA Cohort 4: Your Certificate is Ready' })).toEqual([]);
  });

  it('never takes the unsubscribe link as the job', () => {
    const text = ['New job', '', JOB_TITLE, '', JOB_PARAGRAPH, '', `Unsubscribe ${UNSUBSCRIBE}`].join('\n');
    expect(parseAlertEmail({ html: '', text, subject: `New job in My Feed: ${JOB_TITLE}` })).toEqual([]);
  });

  it('keeps only the post param and checks it is a uuid', () => {
    expect(hrHubPostUrl(`https://careers.thehrhub.com.ng/feed?utm_source=email&post=${POST.toUpperCase()}&x=1`)).toBe(
      `https://careers.thehrhub.com.ng/feed?post=${POST}`,
    );
    expect(hrHubPostUrl('https://careers.thehrhub.com.ng/feed?post=not-a-uuid')).toBeNull();
    expect(hrHubPostUrl(`https://careers.thehrhub.com.ng.evil.example/feed?post=${POST}`)).toBeNull();
    expect(hrHubPostUrl(`http://careers.thehrhub.com.ng/feed?post=${POST}`)).toBeNull();
    expect(hrHubPostUrl(UNSUBSCRIBE)).toBeNull();
  });

  it('keeps a separate url per post after url normalisation', () => {
    const other = '9b8c7d6e-5f4a-4b3c-8d2e-1f0a9b8c7d6e';
    const a = normalizeWebUrl(`https://careers.thehrhub.com.ng/feed?post=${POST}`);
    const b = normalizeWebUrl(`https://careers.thehrhub.com.ng/feed?post=${other}`);
    expect(a).toBe(`https://careers.thehrhub.com.ng/feed?post=${POST}`);
    expect(b).not.toBe(a);
  });
});

describe('decodeEntities', () => {
  it.each([
    ['Konsise Software &middot; Johannesburg (Remote)', 'Konsise Software · Johannesburg (Remote)'],
    ['A &#183; B &#xB7; C', 'A · B · C'],
    ['Q&amp;A &ndash; R&amp;D', 'Q&A – R&D'],
    ['Don&rsquo;t &hellip;', 'Don’t …'],
  ])('decodes %s', (input, output) => {
    expect(decodeEntities(input)).toBe(output);
  });

  it('decodes once, so an escaped code stays a code', () => {
    expect(decodeEntities('&amp;lt;b&amp;gt; and &amp;middot;')).toBe('&lt;b&gt; and &middot;');
  });

  it('leaves unknown names and impossible numbers as they are', () => {
    expect(decodeEntities('&notacode; &#0; &#x110000;')).toBe('&notacode; &#0; &#x110000;');
  });
});

describe('collapseRepeatedTitle', () => {
  it.each([
    ['Full Stack Developer (Python, Node.js)Full Stack Developer (Python, Node.js)', 'Full Stack Developer (Python, Node.js)'],
    ['Backend Engineer Backend Engineer', 'Backend Engineer'],
  ])('collapses %s', (input, output) => {
    expect(collapseRepeatedTitle(input)).toBe(output);
  });

  it.each(['Backend Engineer', 'Go Go Gadget Inc', 'Data Data Engineer', 'Senior QA Engineer - Remote Kake · South Africa'])('keeps %s', (title) => {
    expect(collapseRepeatedTitle(title)).toBe(title);
  });
});

describe('parseAlertEmail: link text', () => {
  it('decodes the middle dot and collapses a title the link holds twice', () => {
    const html = `
      <a href="https://www.linkedin.com/comm/jobs/view/4485794164/"><span class="m">Graduate Developer</span><span class="d">Graduate Developer</span></a>
      <a href="https://www.linkedin.com/comm/jobs/view/4485794165/">Junior Developer Konsise Software &amp;middot; Johannesburg</a>
      <a href="https://www.linkedin.com/comm/jobs/view/4485794166/">QA Engineer Kake &middot; Cairo</a>`;
    expect(parseAlertEmail({ html, text: '', subject: '' }).map((job) => job.title)).toEqual([
      'Graduate Developer',
      'Junior Developer Konsise Software &middot; Johannesburg',
      'QA Engineer Kake · Cairo',
    ]);
  });
});
