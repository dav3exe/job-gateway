// Copied from src/lib/skill-rules.ts by scripts/copy-shared.mjs. Edit it there.
/**
 * The rules for a skill's files, shared with the catalogue (dashboard/src/shared, by scripts/copy-shared.mjs): the
 * admin's form shows them, and the gateway refuses an offer that breaks them, so neither side has to trust the other.
 */

export const MAX_SKILL_FILES = 20;
/** UTF-8 bytes of all files together: well inside the 1 MB a Server Action accepts. */
export const MAX_SKILL_BYTES = 300_000;
export const MAIN_FILE = 'SKILL.md';

export const LICENCE_FILE = /^(licen[cs]e|copying|notice)(\.(md|txt))?$/i;
const PATH = /^[A-Za-z0-9_][\w-]*(\.[\w-]+)*(\/[A-Za-z0-9_][\w-]*(\.[\w-]+)*)*$/;

/** What is wrong with a file's path, or null. Relative, plain names, text files only: agents write these to disk. */
export function pathProblem(path: string): string | null {
  if (!path) return 'Give the file a name.';
  if (path.length > 120) return 'Keep the file name under 120 characters.';
  if (!PATH.test(path)) return 'Use a plain name such as SKILL.md or examples/email.md: letters, numbers, dots, dashes and folders only.';
  const name = path.split('/').at(-1) ?? '';
  if (!/\.(md|txt)$/i.test(name) && !LICENCE_FILE.test(name)) return 'Only text files (.md or .txt) and a LICENSE or NOTICE file can be part of a skill.';
  return null;
}

/**
 * Characters nobody sees: controls, zero-width and direction marks, soft hyphens and the "tag" letters used to hide
 * instructions from a reader but not from an agent. U+FFFD means the file was not text. The joiners that emoji
 * and some languages need (U+200C, U+200D, variation selectors) are allowed.
 */
// eslint-disable-next-line no-control-regex, no-misleading-character-class -- finding these characters is the point
const HIDDEN = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B\u200E\u200F\u2028-\u202E\u2060-\u206F\u3164\uFEFF\uFFA0\uFFF9-\uFFFB\uFFFD\u{E0000}-\u{E007F}]/u;
// eslint-disable-next-line no-misleading-character-class -- each joiner is matched on its own, on purpose
const JOINER_RUN = /[\u200C\u200D\uFE00-\uFE0F\u{E0100}-\u{E01EF}]{3,}/u;
/** Claude Code runs these as commands while it loads a skill, before the agent reads a word of it. */
const RUNS_COMMAND = /!`|^\s*(`{3,}|~{3,})\s*!/;

/** Whether a text holds characters its reader cannot see. */
export const hasHiddenCharacters = (text: string): boolean => text.split('\n').some((line) => HIDDEN.test(line) || JOINER_RUN.test(line));

/** What is wrong with a file's text, with the line it is on, or null. */
export function textProblem(text: string): string | null {
  if (!text.trim()) return 'This file is empty.';
  for (const [index, line] of text.split('\n').entries()) {
    const at = `Line ${String(index + 1)}`;
    if (hasHiddenCharacters(line)) return `${at} has a hidden or unreadable character. Remove it: hidden text can carry instructions nobody sees.`;
    if (RUNS_COMMAND.test(line)) return `${at} makes the agent run a command as the skill loads (the ! form). Skills here are text only.`;
  }
  return null;
}
