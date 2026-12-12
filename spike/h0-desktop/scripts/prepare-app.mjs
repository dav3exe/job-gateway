// Compiles the gateway from the repository's src/ into app/dist and copies the database migrations,
// without touching the repository's own dist/ (a running gateway may be using it).
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(dirname(fileURLToPath(import.meta.url)));
const repo = join(here, '..', '..');
const app = join(here, 'app');
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
// Windows runs npx.cmd through a shell, so quote every argument (the paths can contain spaces).
const win = process.platform === 'win32';
const run = (cmd, args, cwd) => execFileSync(cmd, win ? args.map((a) => `"${a}"`) : args, { cwd, stdio: 'inherit', shell: win });

rmSync(app, { recursive: true, force: true });
mkdirSync(app, { recursive: true });
// The repository's own packages build the gateway; the app gets its own copies of the runtime ones.
run(npx, ['prisma', 'generate'], repo);
run(npx, ['tsc', '-p', 'tsconfig.build.json', '--outDir', join(app, 'dist'), '--sourceMap', 'false'], repo);
cpSync(join(repo, 'docs'), join(app, 'docs'), { recursive: true });
cpSync(join(repo, 'prisma', 'migrations'), join(app, 'migrations'), { recursive: true });
// The gateway is ES modules.
writeFileSync(join(app, 'package.json'), JSON.stringify({ type: 'module' }, null, 2));
console.log('Gateway prepared in', app);
