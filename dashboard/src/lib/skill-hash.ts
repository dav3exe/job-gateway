import { createHash } from 'node:crypto';
import type { SkillFile } from './skill-rules';

/**
 * Proves an agent got exactly the files that were vetted (S2): SHA-256, in hex, of the UTF-8 JSON text
 * [[path, text], ...], sorted by path in code-unit order, with no spaces between the parts.
 */
export function skillHash(files: readonly SkillFile[]): string {
  const sorted = [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return createHash('sha256').update(JSON.stringify(sorted.map((file) => [file.path, file.text])), 'utf8').digest('hex');
}
