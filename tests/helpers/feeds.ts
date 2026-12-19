/** Hand-written feed items in each site's real shape (field names checked against the live feeds on 19 Dec 2026). */

const TEXT = '<p>Build APIs &amp; services in <strong>TypeScript</strong> for a remote team.</p><ul><li>3+ years</li></ul>';

const escapeXml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** One We Work Remotely RSS item: the HTML inside is escaped, as in the real feed. */
export function wwrItem(n: number, options: { title?: string; expires?: string } = {}): string {
  const slug = `acme-backend-engineer-${String(n)}`;
  const description =
    options.title === 'No description'
      ? ''
      : `<img src="https://example.com/logo.gif" /><p><strong>Headquarters:</strong> Lagos</p><p><strong>Application Link:</strong><br><a href="https://acme.example/careers/${String(n)}?ref=wwr&amp;src=rss">apply</a><br>${TEXT}</p>`;
  return `<item>
      <media:content url="https://example.com/logo.gif" type="image/png"/>
      <title>${escapeXml(options.title ?? 'Acme: Backend Engineer & API Lead')}</title>
      <region>Anywhere in the World</region>
      <country>Nigeria</country>
      <state></state>
      <skills>TypeScript, Node.js</skills>
      <category>Back-End Programming</category>
      <type>Full-Time</type>
      <description>${escapeXml(description)}</description>
      <pubDate>Thu, 17 Dec 2026 16:06:01 +0000</pubDate>
      <expires_at>${options.expires ?? 'Sat, 16 Jan 2027 16:06:01 +0000'}</expires_at>
      <guid>https://weworkremotely.com/remote-jobs/${slug}</guid>
      <link>https://weworkremotely.com/remote-jobs/${slug}?utm_source=rss&amp;utm_medium=feed</link>
    </item>`;
}

export function wwrFeed(items: string[]): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:media="http://search.yahoo.com/mrss">
  <channel>
    <title>We Work Remotely</title>
    <ttl>60</ttl>
    ${items.join('\n    ')}
  </channel>
</rss>`;
}

/** One Himalayas API job. */
export function himalayasJob(n: number, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const guid = `https://himalayas.app/companies/acme/jobs/backend-engineer-${String(n)}`;
  return {
    title: `Backend Engineer ${String(n)}`,
    excerpt: 'Build APIs.',
    companyName: 'Acme',
    companySlug: 'acme',
    employmentType: 'Full Time',
    minSalary: null,
    maxSalary: null,
    salaryPeriod: 'annual',
    seniority: ['Mid-level'],
    currency: 'USD',
    locationRestrictions: ['Nigeria', 'Ghana'],
    timezoneRestrictions: [1, 0],
    categories: ['Backend-Developer', 'Node-JS-Developer'],
    parentCategories: ['Software Development'],
    description: TEXT,
    pubDate: 1797627916,
    expiryDate: Date.UTC(2027, 1, 1) / 1000,
    applicationLink: `${guid}?utm_source=api`,
    guid,
    ...overrides,
  };
}
