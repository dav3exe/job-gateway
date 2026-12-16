// Copies the window's markup and styles next to its compiled script (tsc only writes the .mjs files).
import { copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(dirname(fileURLToPath(import.meta.url)));
for (const name of ['index.html', 'styles.css']) {
  copyFileSync(join(here, 'src', 'renderer', name), join(here, 'build', 'renderer', name));
}
