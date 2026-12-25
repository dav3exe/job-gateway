// Copies the rules for website jobs from the gateway (../src) to dashboard/src/shared, so the hosted site checks a
// job exactly as the gateway does. The hosted build sees only this folder's packages, so it cannot import them
// from there. Edit the originals, then run: npm run copy-shared. tests/shared-rules.test.ts fails when they differ.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(import.meta.dirname, '..', '..');

export const SHARED = [
  'src/schemas/website.schema.ts',
  'src/schemas/sync.schema.ts',
  'src/lib/capture-rules.ts',
  'src/lib/draft-rules.ts',
  'src/lib/extract.ts',
  'src/lib/image-type.ts',
  'src/lib/job-text.ts',
  'src/lib/mail-servers.ts',
  'src/lib/send-policy.ts',
  'src/lib/similarity.ts',
  'src/lib/skill-rules.ts',
  'src/lib/sweep.ts',
  'src/lib/url.ts',
  'src/lib/writing-checks.ts',
  'src/lib/writing-standard.ts',
];

/** The copy's path and text: imports between the files point into the one folder. Line endings do not count. */
export function copyOf(file) {
  const text = readFileSync(join(ROOT, file), 'utf8')
    .replaceAll('\r\n', '\n')
    .replace(/from '\.{1,2}\/(?:lib\/|schemas\/)?([\w.-]+)\.js'/g, "from './$1'");
  return { path: join(ROOT, 'dashboard', 'src', 'shared', basename(file)), text: `// Copied from ${file} by scripts/copy-shared.mjs. Edit it there.\n${text}` };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  mkdirSync(join(ROOT, 'dashboard', 'src', 'shared'), { recursive: true });
  for (const { path, text } of SHARED.map(copyOf)) writeFileSync(path, text);
  console.log(`Copied ${String(SHARED.length)} files to dashboard/src/shared.`);
}
