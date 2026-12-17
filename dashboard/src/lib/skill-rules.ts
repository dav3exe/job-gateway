/**
 * The rules of the skill catalogue (docs/plans/skills-and-admin.md, S1), in one place: the admin's form shows them
 * and the server enforces them. Plain functions, so both sides can use them.
 */

/** What an admin ticks, after reading the files, before a skill can be published. */
export const SKILL_CHECKS = [
  { key: 'readInFull', term: 'Read in full', text: 'Every file was read, not only SKILL.md.' },
  { key: 'doesWhatItSays', term: 'Does what it says', text: 'It does only what its description says.' },
  { key: 'worksForOwner', term: 'Works for the owner', text: 'No hidden instructions to post, follow, promote or send data anywhere.' },
  { key: 'keepsRules', term: 'Keeps the rules', text: 'It never tells the agent to ignore its owner, raise permissions, turn off checks or hide what it does.' },
  { key: 'staysInItsJob', term: 'Stays in its job', text: 'No network calls. No reading secrets, .env files, cookies or files outside its job.' },
  { key: 'nothingDisguised', term: 'Nothing disguised', text: 'No encoded or obfuscated text.' },
  { key: 'leavesAgentAlone', term: 'Leaves the agent alone', text: 'No changes to its settings, memory or other skills.' },
  { key: 'sourceRecorded', term: 'Source recorded', text: 'Where it came from, the exact version copied, its author and its licence. For our own, that we wrote it.' },
] as const;

export type SkillCheckKey = (typeof SKILL_CHECKS)[number]['key'];

/**
 * Licences that let us share a changed copy without passing their terms on to the whole work. `notice`: the licence
 * text must travel with the copy. Any other licence needs the author's written permission.
 */
export const SKILL_LICENCES = [
  { id: 'MIT', notice: true },
  { id: 'Apache-2.0', notice: true },
  { id: 'BSD-2-Clause', notice: true },
  { id: 'BSD-3-Clause', notice: true },
  { id: 'ISC', notice: true },
  { id: 'CC-BY-4.0', notice: false },
  { id: 'CC0-1.0', notice: false },
  { id: 'Unlicense', notice: false },
] as const;

export interface SkillFile {
  path: string;
  text: string;
}

export const MAX_SKILL_FILES = 20;
/** UTF-8 bytes of all files together: well inside the 1 MB a Server Action accepts. */
export const MAX_SKILL_BYTES = 300_000;
export const MAIN_FILE = 'SKILL.md';

const LICENCE_FILE = /^(licen[cs]e|copying|notice)(\.(md|txt))?$/i;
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
const HIDDEN = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B\u200E\u200F\u2028-\u202E\u2060-\u206F\u3164\uFEFF\uFFA0\uFFF9-\uFFFB\uFFFD\u{E0000}-\u{E007F}]/u;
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

const FRONT_MATTER = /^---\n([\s\S]*?)\n---(?:\n|$)/;
/** Anything else in the head can change what the agent may do (allowed-tools, hooks, model). */
const HEAD_KEYS = new Set(['name', 'description', 'license', 'metadata']);

/** The skill's id from SKILL.md's head: the `name` line, which is also its folder's name on the agent's side. */
export function readHead(text: string): { slug: string } | { problem: string } {
  const head = FRONT_MATTER.exec(text)?.[1];
  if (head === undefined) return { problem: 'Start SKILL.md with a head: a line of ---, then name: and description: lines, then --- again.' };
  const values = new Map<string, string>();
  for (const line of head.split('\n')) {
    // Indented lines belong to the key above them.
    if (!line.trim() || /^\s/.test(line) || line.startsWith('#')) continue;
    const match = /^([\w-]+):(?:\s+(.*))?$/.exec(line);
    if (!match?.[1]) return { problem: `SKILL.md's head has a line that is not "key: value": ${line.slice(0, 60)}` };
    const key = match[1];
    if (!HEAD_KEYS.has(key)) return { problem: `Remove "${key}" from SKILL.md's head. Only name, description, license and metadata are allowed, because others can change what the agent may do.` };
    if (values.has(key)) return { problem: `SKILL.md's head has "${key}" twice.` };
    values.set(key, (match[2] ?? '').trim());
  }
  const slug = (values.get('name') ?? '').replace(/^(["'])(.*)\1$/, '$2');
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > 64) {
    return { problem: 'Give SKILL.md a name: line of small letters, numbers and dashes, such as "name: cover-letter" (64 characters at most).' };
  }
  if (!values.get('description')) return { problem: 'Give SKILL.md a description: line, which tells an agent when to use the skill.' };
  return { slug };
}

export interface SkillSource {
  /** Null for a skill the team wrote. */
  sourceUrl: string | null;
  sourceRef: string | null;
  author: string | null;
  licence: string | null;
  changes: string | null;
  permissionNote: string | null;
}

/** Why a skill may not be published yet, in words; empty when only the checks are left. */
export function publishBlockers(source: SkillSource, files: readonly SkillFile[]): string[] {
  if (source.sourceUrl === null) return [];
  const blockers: string[] = [];
  if (!source.sourceRef) blockers.push('Record the exact version that was copied.');
  if (!source.author) blockers.push('Record who wrote the original.');
  if (!source.changes) blockers.push('Say what we changed.');
  const licence = SKILL_LICENCES.find((item) => item.id === source.licence);
  if (!licence && !source.permissionNote) {
    blockers.push(
      source.licence
        ? `The licence (${source.licence}) is not one that lets us share a changed copy. Record the author's written permission, or write our own skill instead.`
        : "The original has no licence, so all rights are reserved. Record the author's written permission, or write our own skill instead.",
    );
  }
  if (licence?.notice && !source.permissionNote && !files.some((file) => LICENCE_FILE.test(file.path))) {
    blockers.push(`The ${licence.id} licence asks for its text to travel with the copy. Add the original's LICENSE file.`);
  }
  return blockers;
}
