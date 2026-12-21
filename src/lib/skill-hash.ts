import { createHash } from 'node:crypto';

export interface SkillFile {
  path: string;
  text: string;
}

/**
 * The catalogue's fingerprint of a skill's files (the same as dashboard/src/lib/skill-hash.ts, which made it):
 * SHA-256, in hex, of the UTF-8 JSON text [[path, text], ...], sorted by path in code-unit order, with no spaces.
 * The gateway checks it when a skill is offered, so the agent is never given files that changed on the way.
 */
export function skillHash(files: readonly SkillFile[]): string {
  const sorted = [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return createHash('sha256').update(JSON.stringify(sorted.map((file) => [file.path, file.text])), 'utf8').digest('hex');
}
