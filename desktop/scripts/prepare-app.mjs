// Compiles the gateway from the repository's src/ into desktop/app/dist and copies the guides and database
// migrations beside it, without touching the repository's own dist/ (a running gateway may be using it).
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(dirname(fileURLToPath(import.meta.url)));
const repo = join(here, '..');
const app = join(here, 'app');
const win = process.platform === 'win32';
const npx = win ? 'npx.cmd' : 'npx';
// Windows runs npx.cmd through a shell, so every argument is quoted (the paths can contain spaces).
const run = (cmd, args, cwd) => execFileSync(cmd, win ? args.map((a) => `"${a}"`) : args, { cwd, stdio: 'inherit', shell: win });

rmSync(app, { recursive: true, force: true });
mkdirSync(app, { recursive: true });
run(npx, ['prisma', 'generate'], repo);
run(npx, ['tsc', '-p', 'tsconfig.build.json', '--outDir', join(app, 'dist'), '--sourceMap', 'false'], repo);
// Only the docs the app reads: the agent and setup guides (src/lib/agent-guide.ts) and the agent instructions
// template (desktop/src/main/agent-instructions.ts). Plans and other notes stay out of the installer.
mkdirSync(join(app, 'docs'));
for (const name of ['agent-guide.md', 'setup-guide.md', 'agent-instructions.md']) cpSync(join(repo, 'docs', name), join(app, 'docs', name));
cpSync(join(repo, 'prisma', 'migrations'), join(app, 'migrations'), { recursive: true });
// The gateway is ES modules.
writeFileSync(join(app, 'package.json'), JSON.stringify({ type: 'module' }, null, 2));
console.log('Gateway prepared in', app);
