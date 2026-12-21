/** Hand-written pages in the shapes job sites use (a real job board's JSON-LD was checked on 19 Dec 2026). */

export const POSTING = {
  '@context': 'https://schema.org',
  '@type': 'JobPosting',
  title: 'Frontend Developer',
  description: '<p>Build &amp; ship <strong>React</strong> apps.</p><ul><li>2+ years</li></ul>',
  datePosted: '2026-11-30T15:00:13+00:00',
  validThrough: '2026-12-30T23:59:59+00:00',
  hiringOrganization: { '@type': 'Organization', name: 'Acme Ltd' },
  employmentType: ['FULL_TIME'],
  jobLocation: [{ '@type': 'Place', address: { '@type': 'PostalAddress', addressLocality: 'Ikeja', addressRegion: 'Lagos', addressCountry: 'NG' } }],
  baseSalary: { '@type': 'MonetaryAmount', currency: 'NGN', value: { '@type': 'QuantitativeValue', minValue: 300000, maxValue: 450000, unitText: 'MONTH' } },
};

const MENU = '<nav><a href="/about">About us</a><a href="/jobs">All jobs</a></nav><header>Site header</header>';
const FOOTER = '<footer>Copyright and links <a href="/terms">Terms of use</a></footer>';

export function jobPage(jsonLd: unknown = POSTING): string {
  return `<!doctype html><html><head><title>Frontend Developer at Acme</title>
<script type="application/ld+json">${JSON.stringify(jsonLd)}</script></head>
<body>${MENU}<main><h1>Frontend Developer</h1><p>Lots of page text the job data already holds.</p></main>${FOOTER}</body></html>`;
}

export function listPage(paths: string[]): string {
  return `<!doctype html><html><head><title>Jobs</title></head><body>${MENU}<main><h1>Software jobs</h1>
${paths.map((path, index) => `<div class="job"><a href="${path}">Developer job ${String(index + 1)}</a><p>Lagos</p></div>`).join('\n')}
<a href="https://other.example/job/1">Elsewhere job</a><a href="/jobs/next">Next page</a></main>${FOOTER}</body></html>`;
}

export const CHALLENGE = '<!doctype html><html><head><title>Just a moment...</title></head><body><script src="/cdn-cgi/challenge-platform/h/b/orchestrate/chl_page/v1"></script>Performing security verification</body></html>';
