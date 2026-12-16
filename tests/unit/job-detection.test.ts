import { describe, expect, it } from 'vitest';
import { combinedText, fingerprint } from '../../src/lib/job-text.js';
import { looksLikeJob } from '../../src/services/job.service.js';
import { extensionFor } from '../../src/services/media.service.js';
import { cleanOcrText } from '../../src/services/ocr.service.js';

describe('looksLikeJob', () => {
  it('accepts a typical job post with a role, requirements and an apply link', () => {
    expect(
      looksLikeJob('We are hiring a Backend Developer (Node.js). 2+ years experience. Apply: https://acme.example/jobs/1'),
    ).toBe(true);
  });

  it('accepts a post that only names a role but gives an email to send a CV to', () => {
    expect(looksLikeJob('Admin officer needed in Ikeja for a small logistics firm. Send to hr@firm.example')).toBe(true);
  });

  it('rejects short chatter and long messages without job words', () => {
    expect(looksLikeJob('Is this role still open?')).toBe(false);
    expect(looksLikeJob('Good morning everyone, hope you all had a great weekend and are ready for the week ahead!')).toBe(false);
  });
});

describe('fingerprint', () => {
  it('gives the same key for a repost with different spacing, case and emoji', () => {
    const original = 'HIRING: Backend Developer\nApply: jobs@acme.example';
    const repost = 'hiring 🔥 backend   developer apply: JOBS@acme.example ';

    expect(fingerprint(repost)).toBe(fingerprint(original));
  });

  it('gives different keys for different roles at the same company', () => {
    expect(fingerprint('Acme hiring Backend Developer, cv to hr@acme.example')).not.toBe(
      fingerprint('Acme hiring Frontend Developer, cv to hr@acme.example'),
    );
  });
});

describe('helpers', () => {
  it('combines caption and OCR text, skipping empty parts', () => {
    expect(combinedText('caption', 'from image')).toBe('caption\n\nfrom image');
    expect(combinedText(null, 'from image')).toBe('from image');
    expect(combinedText('  ', null)).toBe('');
  });

  it('maps media types to file extensions and falls back to .bin', () => {
    expect(extensionFor('image/jpeg')).toBe('jpg');
    expect(extensionFor('application/pdf')).toBe('pdf');
    expect(extensionFor('image/jpeg; charset=binary')).toBe('jpg');
    expect(extensionFor(undefined)).toBe('bin');
    expect(extensionFor('application/x-unknown')).toBe('bin');
  });

  it('cleans OCR output without losing line structure', () => {
    expect(cleanOcrText('  WE  ARE HIRING \n\n\n\nBackend   Dev \n')).toBe('WE ARE HIRING\n\nBackend Dev');
  });
});
