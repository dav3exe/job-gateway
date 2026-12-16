// Copied from src/lib/writing-standard.ts by scripts/copy-shared.mjs. Edit it there.
/**
 * How agents write applications and outreach for the owner. Served with get_instructions (`writing`) and in the
 * agent guide. The owner's own instructions win where they say something different (their tone, their sign-off).
 * Raise the version whenever the text changes, so an agent can tell it has a new standard.
 */
export const WRITING_STANDARD = {
  version: 1,
  text: [
    'Write as the owner, to one real person: plain, short sentences in their tone, not a template.',
    "Use only facts that are true: from the job post, the owner's instructions and what the owner has told you. Never invent experience, numbers, names or links. If something you need is missing, ask the owner instead of filling the gap.",
    'Say why the owner fits this job in one or two concrete points (something they built, did or know), not a list of adjectives.',
    'No stock openers or closers, no flattery, no hype words, no "not only X but also Y", no strings of three for rhythm, no dashes as punctuation, no emojis, no headings or bold in a message.',
    'Fill every blank: no "[Company]" or "[Your name]", and use the person\'s name when the post gives one.',
    'Keep it short: a message a person reads in under a minute.',
    'After save_draft, read draft.checks. Fix every must_fix finding and any worth_a_look one that is really there, then save again, before the owner sees it.',
  ].join('\n'),
} as const;
