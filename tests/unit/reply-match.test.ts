import { describe, expect, it } from 'vitest';
import { companyDomain, coreName, headTerms, looksLikeAnswer, matchReply, nameTerms, ownDomain, senderClue, type ExpectedReply, type MailHead } from '../../src/lib/reply-match.js';

const APPLIED = new Date('2026-12-01T10:00:00Z');
const job = (fields: Partial<ExpectedReply> = {}): ExpectedReply => ({
  jobId: 'j1',
  company: 'Maple Grove Hospital',
  title: 'Registered Nurse',
  appliedAt: APPLIED,
  addresses: [],
  domains: [],
  otherNames: [],
  ...fields,
});
const mail = (fields: Partial<MailHead> = {}): MailHead => ({ fromName: 'Dana', fromAddress: 'dana@somewhere.example', subject: 'Hello', date: new Date('2026-12-05T10:00:00Z'), bulk: false, ...fields });

describe('names and domains', () => {
  it('drops legal endings and keeps the name', () => {
    expect(coreName('Acme Widgets, Inc.')).toBe('Acme Widgets');
    expect(coreName('Harbour & Finch Ltd')).toBe('Harbour & Finch');
    expect(coreName('Limited')).toBe('Limited');
  });

  it('finds the domain a company registered, also under country endings', () => {
    expect(ownDomain('careers.acme.co.uk')).toBe('acme.co.uk');
    expect(ownDomain('jobs.acme.com')).toBe('acme.com');
    expect(ownDomain('127.0.0.1')).toBeNull();
    expect(ownDomain('localhost')).toBeNull();
  });

  it('takes no clue from shared addresses, job boards or hiring systems', () => {
    for (const value of ['someone@gmail.com', 'https://www.linkedin.com/jobs/view/1', 'https://boards.greenhouse.io/acme/jobs/1', 'https://forms.gle/x', 'https://acme.wd5.myworkdayjobs.com/x']) {
      expect(companyDomain(value), value).toBeNull();
    }
    expect(companyDomain('https://careers.acme.com/nurse')).toBe('acme.com');
    expect(companyDomain('jobs@acme.com')).toBe('acme.com');
  });
});

describe('matchReply', () => {
  it('takes an exact address whatever the email says', () => {
    expect(matchReply(mail({ fromAddress: 'Dana@Somewhere.example' }), job({ addresses: ['dana@somewhere.example'] }))).toBe('yes');
  });

  it("takes the company's own domain, its subdomains, and a domain that is its name", () => {
    expect(matchReply(mail({ fromAddress: 'hr@mail.mgh.example' }), job({ domains: ['mgh.example'] }))).toBe('yes');
    expect(matchReply(mail({ fromAddress: 'hr@maplegrovehospital.org' }), job())).toBe('yes');
    expect(matchReply(mail({ fromAddress: 'hr@notmgh.example' }), job({ domains: ['mgh.example'] }))).toBe('no');
  });

  it('takes a name of two words or more from any address', () => {
    expect(matchReply(mail({ subject: 'Your visit to Maple Grove Hospital' }), job())).toBe('yes');
    expect(matchReply(mail({ fromName: 'Dana at MAPLE GROVE hospital' }), job())).toBe('yes');
    expect(matchReply(mail({ subject: 'Maple Grove' }), job())).toBe('no');
  });

  it('needs a second clue for a one-word name', () => {
    const bright = job({ company: 'Bright', title: 'Sales Associate' });
    expect(matchReply(mail({ subject: 'A bright idea for the weekend' }), bright)).toBe('needs_text');
    expect(matchReply(mail({ subject: 'A bright idea for the weekend' }), bright, 'Come and paint with us.')).toBe('no');
    expect(matchReply(mail({ subject: 'Thank you for your application to Bright' }), bright)).toBe('yes');
    expect(matchReply(mail({ subject: 'Bright: sales associate' }), bright)).toBe('yes');
    expect(matchReply(mail({ subject: 'Brighton news' }), bright, 'your application')).toBe('no');
  });

  it('takes a hiring system only when it names the company', () => {
    const system = { fromAddress: 'no-reply@us.greenhouse-mail.io', subject: 'Thank you for applying' };
    expect(matchReply(mail(system), job())).toBe('needs_text');
    expect(matchReply(mail(system), job(), 'Thanks for applying to Maple Grove Hospital.')).toBe('yes');
    expect(matchReply(mail(system), job(), 'Thanks for applying to Lakeside Dental.')).toBe('no');
    expect(matchReply(mail({ ...system, subject: 'Your application to Maple Grove Hospital' }), job())).toBe('yes');
  });

  it("leaves a company's newsletters alone, and takes its automatic answers", () => {
    const list = { fromAddress: 'news@mgh.example', bulk: true, subject: 'Winter sale' };
    const known = job({ domains: ['mgh.example'] });
    expect(matchReply(mail(list), known, 'Everything half price.')).toBe('no');
    expect(matchReply(mail(list), known, 'We received your application and will be in touch.')).toBe('yes');
  });

  it('never takes sign-in codes, account emails or job adverts', () => {
    for (const subject of ['Your verification code for Maple Grove Hospital', 'Maple Grove Hospital: reset your password', 'Verify your Maple Grove Hospital account', 'Maple Grove Hospital is hiring', 'New jobs at Maple Grove Hospital']) {
      expect(matchReply(mail({ subject, fromAddress: 'no-reply@myworkday.com' }), job(), 'your application to Maple Grove Hospital'), subject).toBe('no');
    }
  });

  it('takes nothing from before the application, with a day of slack', () => {
    const named = { subject: 'Maple Grove Hospital interview' };
    expect(matchReply(mail({ ...named, date: new Date('2026-11-28T10:00:00Z') }), job())).toBe('no');
    expect(matchReply(mail({ ...named, date: new Date('2026-11-30T12:00:00Z') }), job())).toBe('yes');
  });

  describe('a name spelled with or without its spaces', () => {
    const SYSTEM = 'no-reply@us.greenhouse-mail.io';
    const spellings: [saved: string, written: string][] = [['Acme Labs', 'AcmeLabs'], ['AcmeLabs', 'Acme Labs'], ['Acmelabs', 'Acme Labs'], ['Acme-Labs', 'AcmeLabs'], ['Acme Labs, Inc.', 'ACMELABS']];

    it.each(spellings)('%s is found as %s from a hiring system', (saved, written) => {
      const acme = job({ company: saved });
      expect(matchReply(mail({ fromAddress: SYSTEM, fromName: written, subject: 'Your application' }), acme)).toBe('yes');
      expect(matchReply(mail({ fromAddress: SYSTEM, subject: `Your application to ${written}` }), acme)).toBe('yes');
      expect(matchReply(mail({ fromAddress: SYSTEM, subject: 'An update' }), acme, `Thank you for applying to ${written}. We chose other candidates.`)).toBe('yes');
    });

    it.each(spellings)('%s is found as %s from any other address, with a second clue', (saved, written) => {
      const acme = job({ company: saved });
      expect(matchReply(mail({ subject: `Your application to ${written}` }), acme)).toBe('yes');
      expect(matchReply(mail({ fromName: `${written} Careers`, subject: 'An update' }), acme)).toBe('needs_text');
      expect(matchReply(mail({ fromName: `${written} Careers`, subject: 'An update' }), acme, 'We chose other candidates.')).toBe('yes');
      expect(matchReply(mail({ fromName: `${written} Careers`, subject: 'An update' }), acme, 'Our new shop is open.')).toBe('no');
    });

    it('takes a sender name in small letters', () => {
      expect(matchReply(mail({ fromAddress: SYSTEM, fromName: 'acmelabs', subject: 'Your application' }), job({ company: 'Acme Labs' }))).toBe('yes');
    });

    it('never matches part of a longer word, or a name split between the sender and the subject', () => {
      const acme = job({ company: 'Acme Labs' });
      for (const subject of ['Your application to AcmeLabsworth', 'Your application to MyAcmeLabs', 'Your application to Acme Labsworth', 'Your application to Acme']) {
        expect(matchReply(mail({ subject }), acme), subject).toBe('no');
      }
      expect(matchReply(mail({ fromName: 'Acme', subject: 'Labs: your application' }), job({ company: 'AcmeLabs' }))).toBe('no');
    });

    it('does not take everyday or short words for a company', () => {
      const system = mail({ fromAddress: SYSTEM, subject: 'Your application' });
      expect(matchReply(system, job({ company: 'Onboard' }), 'We hope to welcome you on board at Pinecrest.')).toBe('no');
      expect(matchReply(system, job({ company: 'In Sight' }), 'Thank you for the insight you shared with Pinecrest.')).toBe('no');
      expect(matchReply(system, job({ company: 'A I M' }), 'Our AIM is to answer everyone.')).toBe('no');
      expect(matchReply(mail({ subject: 'Your application is now on board' }), job({ company: 'Onboard' }))).toBe('no');
    });

    it('asks the mail server for each spelling once', () => {
      expect(nameTerms([job({ company: 'AcmeLabs' })]).map((term) => term.toLowerCase())).toEqual(['acmelabs', 'acme labs']);
      expect(headTerms([job({ company: 'Acme Labs' })]).subject.map((term) => term.toLowerCase())).toEqual(['acme labs', 'acmelabs']);
      expect(nameTerms([job({ company: 'Bright' })])).toHaveLength(1);
    });
  });

  it('reads names with accents and punctuation the same way', () => {
    expect(matchReply(mail({ subject: 'Interview at Cafe Ete' }), job({ company: 'Café Été' }))).toBe('yes');
    expect(matchReply(mail({ subject: 'Harbour and Finch' }), job({ company: 'Harbour & Finch', otherNames: ['Harbour and Finch'] }))).toBe('yes');
  });
});

describe('emails that name no company', () => {
  const service = { fromAddress: 'no-reply@us.greenhouse-mail.io', subject: 'An update' };

  it('takes only what reads like an answer, and only from a hiring service', () => {
    expect(looksLikeAnswer(mail(service), 'We chose other candidates.')).toBe(true);
    expect(looksLikeAnswer(mail(service), 'Our offices are closed.')).toBe(false);
    expect(looksLikeAnswer(mail({ ...service, subject: 'Your verification code' }), 'for your application')).toBe(false);
    expect(looksLikeAnswer(mail({ ...service, fromAddress: 'jobs@linkedin.com' }), 'your application')).toBe(false);
    expect(looksLikeAnswer(mail({ subject: 'Your application' }), 'your application')).toBe(false);
  });

  it('remembers an address, or a name from a service every company shares, never a name that could be anyone', () => {
    expect(senderClue('Dana', 'Dana@Pinecrest.example')).toBe('dana@pinecrest.example');
    expect(senderClue('Northwind Talent', service.fromAddress)).toBe('Northwind Talent');
    for (const name of ['Hiring Team', 'No Reply', 'Greenhouse', 'Workday Notifications', '', null]) expect(senderClue(name, service.fromAddress), String(name)).toBeNull();
  });
});
