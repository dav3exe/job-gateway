// Copied from src/lib/writing-checks.ts by scripts/copy-shared.mjs. Edit it there.
import { z } from 'zod';

/**
 * Checks on a draft application or outreach message, run on this computer with plain rules (no AI model, nothing
 * leaves the machine). "must_fix" findings stop the draft being approved or marked sent; "worth_a_look" ones are
 * shown to the agent and the owner. The phrase lists are our own and meant to grow: add to them with a test.
 */

export type WritingCheckLevel = 'must_fix' | 'worth_a_look';

export type WritingRule =
  | 'placeholder'
  | 'chat_leftover'
  | 'too_short'
  | 'stock_phrase'
  | 'ai_word'
  | 'hype'
  | 'not_only_but_also'
  | 'dash'
  | 'emoji'
  | 'exclamations'
  | 'too_long';

/** A type alias, not an interface, so it can be stored as JSON (Prisma's Json input wants an index signature). */
export type WritingCheck = {
  rule: WritingRule;
  level: WritingCheckLevel;
  /** The words that set it off, as written (cut short when long); empty for whole-message rules. */
  quote: string;
  /** One line on what to do instead. */
  hint: string;
};

/** Checks read back from the database: anything that does not match is ignored and the draft checked again. */
export const storedWritingChecksSchema = z.array(
  z.object({ rule: z.string(), level: z.enum(['must_fix', 'worth_a_look']), quote: z.string(), hint: z.string() }),
);

/** Channels where the message is a written application, so a one-liner is not enough. */
const LONG_FORM_CHANNELS = new Set(['email', 'form']);
/** Rough word limits: a chat message or DM, and an email or cover letter. */
const MAX_WORDS_SHORT = 250;
const MAX_WORDS_LONG = 400;
const MIN_WORDS_LONG_FORM = 20;
const MAX_FINDINGS = 25;
const QUOTE_MAX = 60;

interface PatternRule {
  rule: WritingRule;
  level: WritingCheckLevel;
  hint: string;
  patterns: RegExp[];
}

/** Whole words or phrases, case-insensitive; `\b` keeps "dynamics" out of "dynamic" and so on. */
const words = (list: string[]) => list.map((item) => new RegExp(`\\b${item}\\b`, 'giu'));

const PATTERN_RULES: PatternRule[] = [
  {
    rule: 'placeholder',
    level: 'must_fix',
    hint: 'Fill this in with the real name or detail, or ask the owner if you do not know it.',
    patterns: [
      /\[(?:[^\]\n]{0,40}\b(?:company|name|role|position|title|manager|insert|recipient|date|link|url|skill|team|job)\b[^\]\n]{0,40})\]/giu,
      /\{\{?\s*[\w.]{1,40}\s*\}?\}/gu,
      /<\s*(?:insert|your|company|name|recipient|role)\b[^>\n]{0,40}>/giu,
      /\blorem ipsum\b/giu,
      /\b(?:XXX|TBD|TODO)\b/gu,
    ],
  },
  {
    rule: 'chat_leftover',
    level: 'must_fix',
    hint: 'This is the assistant talking, not the owner. Remove it so only the message itself is left.',
    patterns: [
      /\bas an ai\b/giu,
      /\bas a (?:large )?language model\b/giu,
      /^\s*(?:sure|certainly|of course|absolutely)[!,.:]/gimu,
      /\bhere(?:'s| is) (?:a|an|the|your) (?:draft|message|cover letter|email|application|revised version|version)\b/giu,
      /\bi hope this helps\b/giu,
      /\blet me know if you(?:'d| would) like (?:me to|any changes|anything)\b/giu,
      /\bfeel free to (?:adjust|customi[sz]e|edit|tweak|modify)\b/giu,
    ],
  },
  {
    rule: 'stock_phrase',
    level: 'worth_a_look',
    hint: 'A recruiter has read this line a thousand times. Say the specific thing instead, or leave it out.',
    patterns: words([
      'i am writing to (?:express|apply|convey)',
      "i'm writing to (?:express|apply)",
      'i hope (?:this|my) (?:message|email|note) finds you well',
      'i hope you are (?:doing )?well',
      'i am excited to apply',
      "i'm excited to apply",
      'i (?:would|will) be (?:a )?(?:great|perfect|ideal) (?:fit|addition|asset)',
      'i look forward to hearing from you at your (?:earliest )?convenience',
      'thank you for (?:your )?(?:time and )?consideration',
      'please (?:do not|don\'t) hesitate to (?:contact|reach out)',
      'to whom it may concern',
      'in today\'s (?:fast-paced|ever-changing|competitive|digital)',
      'i am confident that my',
      'with a strong (?:background|foundation) in',
    ]),
  },
  {
    rule: 'ai_word',
    level: 'worth_a_look',
    hint: 'A word people now read as AI writing. Use the plain word you would say out loud.',
    patterns: words([
      'delv(?:e|es|ed|ing)',
      'leverag(?:e|es|ed|ing)',
      'synerg(?:y|ies)',
      'tapestry',
      'seamless(?:ly)?',
      'cutting-edge',
      'game-changer',
      'testament',
      'embark(?:ed|ing)?',
      'realm',
      'unwavering',
      'meticulous(?:ly)?',
      'spearhead(?:ed|ing)?',
      'robust',
      'navigat(?:e|ing) the complexities',
      'thrilled',
      'elevate',
      'foster(?:ing)?',
    ]),
  },
  {
    rule: 'hype',
    level: 'worth_a_look',
    hint: 'A claim with nothing behind it. Replace it with one thing the owner did: "I built X for Y".',
    patterns: words([
      'perfect fit',
      'highly motivated',
      'proven track record',
      'results-driven',
      'detail-oriented',
      'team player',
      'go-getter',
      'rockstar',
      'ninja',
      'passionate about',
      'hit the ground running',
      'think outside the box',
      'dynamic (?:team|environment|professional|individual)',
      'world-class',
    ]),
  },
  {
    rule: 'not_only_but_also',
    level: 'worth_a_look',
    hint: 'Say the point once, plainly, instead of setting it up as a contrast.',
    patterns: [/\bnot only\b[^.!?\n]{0,100}\bbut also\b/giu],
  },
  {
    rule: 'dash',
    level: 'worth_a_look',
    hint: 'Use a full stop, comma or "and" instead of a dash.',
    patterns: [/[—–]/gu, /(?<=\w) - (?=\w)/gu],
  },
  {
    rule: 'emoji',
    level: 'worth_a_look',
    hint: 'Leave emojis out of an application or a first message.',
    patterns: [/\p{Extended_Pictographic}/gu],
  },
];

const HINTS = {
  tooShort: 'An application this short says nothing about the owner. Add one or two concrete reasons they fit this job.',
  tooLong: (limit: number) => `Long for this kind of message (about ${String(limit)} words is plenty). Keep the one or two points that matter.`,
  exclamations: 'Several exclamation marks read as forced. Keep one at most.',
};

const countWords = (text: string) => text.split(/\s+/u).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;

function quoteOf(match: string): string {
  const flat = match.replace(/\s+/gu, ' ').trim();
  return flat.length > QUOTE_MAX ? `${flat.slice(0, QUOTE_MAX - 1)}…` : flat;
}

/** Every finding for one draft: must fix first, then the rest in the order they appear. */
export function checkWriting(input: { text: string; subject?: string | null; channel?: string | null }): WritingCheck[] {
  const text = [input.subject, input.text].filter(Boolean).join('\n');
  const found: (WritingCheck & { at: number })[] = [];
  const seen = new Set<string>();

  for (const { rule, level, hint, patterns } of PATTERN_RULES) {
    for (const pattern of patterns) {
      for (const match of text.matchAll(pattern)) {
        const quote = quoteOf(match[0]);
        // Dashes and emojis repeat; one finding each says enough.
        const key = rule === 'dash' || rule === 'emoji' ? rule : `${rule}:${quote.toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        found.push({ rule, level, quote, hint, at: match.index });
      }
    }
  }

  const exclamations = (input.text.match(/!/gu) ?? []).length;
  if (exclamations >= 3) found.push({ rule: 'exclamations', level: 'worth_a_look', quote: '', hint: HINTS.exclamations, at: Number.MAX_SAFE_INTEGER });

  const longForm = LONG_FORM_CHANNELS.has(input.channel ?? '');
  const count = countWords(input.text);
  if (longForm && count < MIN_WORDS_LONG_FORM) {
    found.push({ rule: 'too_short', level: 'worth_a_look', quote: '', hint: HINTS.tooShort, at: -1 });
  }
  const limit = longForm ? MAX_WORDS_LONG : MAX_WORDS_SHORT;
  if (count > limit) found.push({ rule: 'too_long', level: 'worth_a_look', quote: '', hint: HINTS.tooLong(limit), at: Number.MAX_SAFE_INTEGER });

  return found
    .sort((a, b) => (a.level === b.level ? a.at - b.at : a.level === 'must_fix' ? -1 : 1))
    .slice(0, MAX_FINDINGS)
    .map(({ rule, level, quote, hint }) => ({ rule, level, quote, hint }));
}

export const hasMustFix = (checks: readonly WritingCheck[]) => checks.some((check) => check.level === 'must_fix');

/** The must-fix findings in one sentence, for a 409 the agent or owner reads. */
export function mustFixMessage(checks: readonly WritingCheck[]): string {
  const items = checks.filter((check) => check.level === 'must_fix').map((check) => (check.quote ? `${check.rule} ("${check.quote}")` : check.rule));
  return `Fix these in the draft first: ${items.join(', ')}. Save it again with save_draft.`;
}
