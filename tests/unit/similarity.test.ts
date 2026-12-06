import { describe, expect, it } from 'vitest';
import { jaccard, specificLink, wordSet } from '../../src/lib/similarity.js';

describe('jaccard on word sets', () => {
  it('scores a reworded repost of the same job high', () => {
    const original = wordSet(
      'We are hiring a Backend Developer at Acme. Node.js, PostgreSQL, 3 years experience. Lagos or remote. Send CV to hr@acme.example',
    );
    const repost = wordSet(
      '🔥 Acme is hiring: Backend Developer. Node.js, PostgreSQL, 3 years experience, Lagos or remote. Send your CV to hr@acme.example',
    );

    expect(jaccard(original, repost)).toBeGreaterThanOrEqual(0.8);
  });

  it('scores two different roles at the same company below the threshold', () => {
    const backend = wordSet('Acme is hiring a Backend Developer. Node.js, PostgreSQL, 3 years experience. Send CV to hr@acme.example');
    const designer = wordSet('Acme is hiring a Product Designer. Figma, user research, 2 years experience. Send CV to hr@acme.example');

    expect(jaccard(backend, designer)).toBeLessThan(0.8);
  });

  it('is 0 for empty text', () => {
    expect(jaccard(wordSet(''), wordSet('anything here'))).toBe(0);
  });
});

describe('specificLink', () => {
  it('keeps job-specific links and drops tracking parameters', () => {
    expect(specificLink('https://acme.example/jobs/backend-dev-123?utm_source=whatsapp')).toBe('acme.example/jobs/backend-dev-123');
    expect(specificLink('www.acme.example/careers/42/')).toBe('acme.example/careers/42');
    expect(specificLink('https://forms.gle/AbCdEf123')).toBe('forms.gle/abcdef123');
  });

  it('treats home pages and generic careers pages as shared by many jobs', () => {
    expect(specificLink('https://acme.example')).toBeNull();
    expect(specificLink('https://acme.example/careers')).toBeNull();
    expect(specificLink('https://acme.example/jobs/')).toBeNull();
  });

  it('returns null for text that is not a URL', () => {
    expect(specificLink('http://')).toBeNull();
  });
});
