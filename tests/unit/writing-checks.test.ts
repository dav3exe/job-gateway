import { describe, expect, it } from 'vitest';
import { checkWriting, hasMustFix, mustFixMessage, type WritingRule } from '../../src/lib/writing-checks.js';

const rules = (text: string, channel = 'whatsapp', subject?: string) => checkWriting({ text, channel, subject: subject ?? null }).map((check) => check.rule);

/** A message a person would write: none of the rules should fire on it. */
const GOOD =
  'Hi Ada, I saw the backend role at Kora in the Reerac group. I built the payments API for a clinic booking app in Node and Postgres, and I run its CI on GitHub Actions. ' +
  'Could we talk this week? My CV is attached. Thanks, Tolu';

describe('a plain, specific message', () => {
  it('has no findings, as chat or email', () => {
    expect(checkWriting({ text: GOOD, channel: 'whatsapp' })).toEqual([]);
    expect(checkWriting({ text: GOOD, channel: 'email', subject: 'Backend role at Kora' })).toEqual([]);
  });

  it('leaves ordinary words alone (dynamics, robustly-named things are not flagged as whole words)', () => {
    expect(rules('I studied fluid dynamics and wrote a well-tested parser. Range: 10-20 users.')).toEqual([]);
  });
});

describe('must fix', () => {
  it.each<[string, WritingRule]>([
    ['Dear [Hiring Manager name], I want this job.', 'placeholder'],
    ['Hi {{firstName}}, I saw your post.', 'placeholder'],
    ['I would love to join <insert company>.', 'placeholder'],
    ['Lorem ipsum dolor sit amet.', 'placeholder'],
    ['Sure! Hi Ada, I saw the post.', 'chat_leftover'],
    ["Here's a draft message you can send: Hi Ada.", 'chat_leftover'],
    ['Hi Ada, I saw the post. I hope this helps!', 'chat_leftover'],
    ['As an AI, I cannot apply for you.', 'chat_leftover'],
  ])('flags %s as %s and blocks it', (text, rule) => {
    const checks = checkWriting({ text, channel: 'whatsapp' });
    expect(checks.map((check) => check.rule)).toContain(rule);
    expect(hasMustFix(checks)).toBe(true);
    expect(mustFixMessage(checks)).toContain(rule);
  });

  it('notes a one-line email or form application (worth a look, so a short note the owner writes is not blocked), but not a chat message', () => {
    expect(hasMustFix(checkWriting({ text: 'Please find my CV attached.', channel: 'email' }))).toBe(false);
    expect(rules('Please find my CV attached.', 'email')).toContain('too_short');
    expect(rules('Please find my CV attached.', 'form')).toContain('too_short');
    expect(rules('Hi Ada, is the role still open?', 'whatsapp')).not.toContain('too_short');
  });

  it('lists must fix first', () => {
    const checks = checkWriting({ text: 'I am passionate about [Company].', channel: 'whatsapp' });
    expect(checks[0]?.level).toBe('must_fix');
  });
});

describe('worth a look', () => {
  it.each<[string, WritingRule]>([
    ['I am writing to express my interest in the role.', 'stock_phrase'],
    ['I hope this message finds you well.', 'stock_phrase'],
    ['I would love to leverage my skills here.', 'ai_word'],
    ['Let me delve into why I fit.', 'ai_word'],
    ['I am a highly motivated team player.', 'hype'],
    ['I am the perfect fit for this role.', 'hype'],
    ['I bring not only skill but also drive.', 'not_only_but_also'],
    ['I build APIs — fast ones.', 'dash'],
    ['I build APIs - fast ones.', 'dash'],
    ['Excited to apply \u{1F680}', 'emoji'],
    ['Hi! I saw it! Love it!', 'exclamations'],
  ])('flags %s as %s without blocking', (text, rule) => {
    const checks = checkWriting({ text, channel: 'whatsapp' });
    expect(checks.map((check) => check.rule)).toContain(rule);
    expect(checks.find((check) => check.rule === rule)?.level).toBe('worth_a_look');
  });

  it('quotes the words, and reports a repeated dash or emoji once', () => {
    const checks = checkWriting({ text: 'Fast — tested — shipped \u{1F680}\u{1F680}', channel: 'whatsapp' });
    expect(checks.filter((check) => check.rule === 'dash')).toHaveLength(1);
    expect(checks.filter((check) => check.rule === 'emoji')).toHaveLength(1);
    const stock = checkWriting({ text: 'I hope this message finds you well.', channel: 'x' })[0];
    expect(stock?.quote).toBe('I hope this message finds you well');
  });

  it('checks the subject line too', () => {
    expect(rules(GOOD, 'email', 'Passionate about [Role]')).toEqual(expect.arrayContaining(['placeholder', 'hype']));
  });

  it('says when a message runs long, with a higher limit for email', () => {
    const long = Array.from({ length: 300 }, () => 'word').join(' ');
    expect(rules(long, 'whatsapp')).toContain('too_long');
    expect(rules(long, 'email')).not.toContain('too_long');
  });
});
