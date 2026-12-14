/**
 * First-time setup in one command (npm run setup), after `npm install`:
 *   1. creates .env from .env.example if there is none, and fills in the secret keys that are still
 *      empty (AUTH_ENCRYPTION_KEY, API_KEY, AGENT_API_KEY); keys that already have a value are kept;
 *   2. creates or updates the database (prisma migrate deploy) and builds the gateway;
 *   3. sets up the dashboard: its .env.local and the password you sign in with.
 * Safe to run again. It never prints a secret. It stops first on a Node.js too old for the gateway. Run with
 * no terminal to type in (for example by an AI agent), it does everything but the password and says how to
 * finish, since the password must be typed by the person.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { nodeVersionProblem, prepareEnvFile } from '../src/lib/env-setup.js';
import { isModelDownloaded, isSemanticSearchSupported, isSpeechModelDownloaded, MODELS, SPEECH_MODELS } from '../src/lib/models.js';

const root = join(import.meta.dirname, '..');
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

const tooOld = nodeVersionProblem(process.version);
if (tooOld) {
  console.error(tooOld);
  process.exit(1);
}

step('1 of 3: settings (.env)');
for (const message of prepareEnvFile(root).messages) console.log(message);
console.log('Optional settings (Telegram, alert emails, a job group to watch) are explained in .env; the dashboard can do most of it.');

step('2 of 3: database and build');
run(npx, ['prisma', 'migrate', 'deploy'], root);
run(npm, ['run', 'build'], root);

step('3 of 3: dashboard');
if (!existsSync(join(dashboard, 'node_modules'))) run(npm, ['install'], dashboard);
run(npm, ['run', 'setup-env'], dashboard);
const local = existsSync(join(dashboard, '.env.local')) ? readFileSync(join(dashboard, '.env.local'), 'utf8') : '';
const passwordSet = /^DASHBOARD_PASSWORD_HASH_B64=.+$/m.test(local);
if (passwordSet) {
  console.log('A dashboard password is already set. To change it: npm run set-password in the dashboard folder.');
} else if (!process.stdin.isTTY) {
  // Typing is hidden, so it needs a real terminal; an agent's shell has none. Everything else is done.
  console.log(
    `No terminal to type a password in, so the dashboard password is not set yet. The person who will sign in runs this in their own terminal, in the dashboard folder:\n  ${npm} run set-password`,
  );
} else {
  console.log('Choose the password you will sign in to the dashboard with.');
  run(npm, ['run', 'set-password'], dashboard);
}

const searchSupported = isSemanticSearchSupported();
const modelsMissing =
  (searchSupported && !isModelDownloaded(root, MODELS.embeddings)) || !isSpeechModelDownloaded(root, SPEECH_MODELS.parakeet) || !isSpeechModelDownloaded(root, SPEECH_MODELS.language);
if (modelsMissing) {
  console.log(`\nOptional: voice note transcription${searchSupported ? ', dictation and search by meaning' : ' and dictation'} need local models (about 790 MB, once):\n  ${npm} run models:download`);
}

console.log(`
Setup ${passwordSet || process.stdin.isTTY ? 'done' : 'done, except the dashboard password (above)'}. Start the gateway here and the dashboard in a second terminal:
  ${npm} start            (or ${npm} run dev while changing code)
  cd dashboard && ${npm} run dev
Then open http://127.0.0.1:4200, sign in, and follow "Set up your gateway" on the Gateway page.`);
