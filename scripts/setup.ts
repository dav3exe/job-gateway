/**
 * First-time setup in one command (npm run setup), after `npm install`:
 *   1. creates .env from .env.example if there is none, and fills in the secret keys that are still
 *      empty (AUTH_ENCRYPTION_KEY, API_KEY, AGENT_API_KEY); keys that already have a value are kept;
 *   2. creates or updates the database (prisma migrate deploy) and builds the gateway;
 *   3. sets up the dashboard: its .env.local and the password you sign in with.
 * Safe to run again. It never prints a secret.
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fillGeneratedKeys } from '../src/lib/env-setup.js';

const root = join(import.meta.dirname, '..');
const envPath = join(root, '.env');
const dashboard = join(root, 'dashboard');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';

function step(title: string): void {
  console.log(`\n== ${title}`);
}

/** Runs a command in the terminal the user is looking at; stops the setup if it fails. */
function run(command: string, args: string[], cwd: string): void {
  // Windows needs the shell to run npm.cmd; the arguments are fixed words written here, never user input,
  // so they are passed as one command line (Node warns when separate arguments go through a shell).
  const result = process.platform === 'win32'
    ? spawnSync([command, ...args].join(' '), { cwd, stdio: 'inherit', shell: true })
    : spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (result.status !== 0) {
    console.error(`\nStopped: "${command} ${args.join(' ')}" failed (exit ${String(result.status)}). Fix the message above and run npm run setup again.`);
    process.exit(1);
  }
}

step('1 of 3: settings (.env)');
if (!existsSync(envPath)) {
  copyFileSync(join(root, '.env.example'), envPath);
  console.log('Created .env from .env.example.');
}
const { text, filled } = fillGeneratedKeys(readFileSync(envPath, 'utf8'));
if (filled.length > 0) {
  writeFileSync(envPath, text);
  console.log(`Generated ${filled.join(', ')} (kept in .env, not shown).`);
} else {
  console.log('The secret keys were already set; left as they are.');
}
console.log('Optional settings (Telegram, alert emails, a job group to watch) are explained in .env; the dashboard can do most of it.');

step('2 of 3: database and build');
run(npx, ['prisma', 'migrate', 'deploy'], root);
run(npm, ['run', 'build'], root);

step('3 of 3: dashboard');
if (!existsSync(join(dashboard, 'node_modules'))) run(npm, ['install'], dashboard);
run(npm, ['run', 'setup-env'], dashboard);
const local = existsSync(join(dashboard, '.env.local')) ? readFileSync(join(dashboard, '.env.local'), 'utf8') : '';
if (/^DASHBOARD_PASSWORD_HASH_B64=.+$/m.test(local)) {
  console.log('A dashboard password is already set. To change it: npm run set-password in the dashboard folder.');
} else {
  console.log('Choose the password you will sign in to the dashboard with.');
  run(npm, ['run', 'set-password'], dashboard);
}

console.log(`
Setup done. Start the gateway here and the dashboard in a second terminal:
  ${npm} start            (or ${npm} run dev while changing code)
  cd dashboard && ${npm} run dev
Then open http://127.0.0.1:4200, sign in, and follow "Set up your gateway" on the Gateway page.`);
