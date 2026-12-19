// Starts a throwaway test gateway beside the real one: its own port, its own empty database and folder, test keys
// it makes itself, and no WhatsApp, Telegram or email, so nothing it does can reach the gateway you really use.
// Usage: npm run gateway:test -- [--port 4198] [--origin https://your-preview.vercel.app] [--dir <folder>] [--fresh]
// Pair a browser with it from the dashboard's Gateway page (the pairing code is printed here). Stop it with Ctrl+C.
// Seed it with test jobs in a second terminal: npm run gateway:test:seed
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { isDashboardOrigin } from '../src/config/env.js';

const LIVE_PORTS = [4100, 4200];
const root = resolve(import.meta.dirname, '..');

const { values } = parseArgs({
  options: {
    port: { type: 'string', default: '4198' },
    origin: { type: 'string', multiple: true, default: [] },
    dir: { type: 'string', default: join(tmpdir(), 'job-gateway-test') },
    fresh: { type: 'boolean', default: false },
  },
});

const port = Number(values.port);
if (!Number.isInteger(port) || port < 1024 || port > 65_535) throw new Error('--port must be a number from 1024 to 65535.');
if (LIVE_PORTS.includes(port)) throw new Error(`Port ${String(port)} is the real gateway's or dashboard's. Pick another, such as 4198.`);
const dir = resolve(values.dir);
// Never inside this project's own data folder, where the real database lives.
if (dir.startsWith(join(root, 'data'))) throw new Error('The test folder must not be inside the project\'s data folder.');
const origins = values.origin.length > 0 ? values.origin : ['http://127.0.0.1:4200'];
for (const origin of origins) if (!isDashboardOrigin(origin)) throw new Error(`"${origin}" is not an exact web origin (https, or http on this computer, no path).`);

if (values.fresh && existsSync(dir)) rmSync(dir, { recursive: true, force: true });
mkdirSync(join(dir, 'media'), { recursive: true });

// Keys are made once and kept with the test data, so a restart keeps the same encrypted data readable.
const keysFile = join(dir, 'keys.json');
if (!existsSync(keysFile)) {
  writeFileSync(keysFile, JSON.stringify({ AUTH_ENCRYPTION_KEY: randomBytes(32).toString('base64'), API_KEY: randomBytes(36).toString('hex') }), { mode: 0o600 });
}
const keys = JSON.parse(readFileSync(keysFile, 'utf8')) as { AUTH_ENCRYPTION_KEY: string; API_KEY: string };

const account = origins.find((origin) => origin.startsWith('https://'));
const testEnv: NodeJS.ProcessEnv = {
  ...process.env,
  JOB_GATEWAY_TEST: '1',
  DATABASE_URL: `file:${join(dir, 'gateway.db').replaceAll('\\', '/')}`,
  AUTH_ENCRYPTION_KEY: keys.AUTH_ENCRYPTION_KEY,
  API_KEY: keys.API_KEY,
  PORT: String(port),
  DASHBOARD_ORIGINS: origins.join(','),
  // A hosted origin also links this gateway to the signed-in account and reads that site's notices.
  ACCOUNT_LINK_URL: account ?? '',
  NOTICES_URL: account ?? '',
  MEDIA_DIR: join(dir, 'media'),
  WHATSAPP_ENABLED: 'false',
  TELEGRAM_ENABLED: 'false',
  OCR_ENABLED: 'false',
  TRANSCRIPTION_ENABLED: 'false',
  SEMANTIC_SEARCH_ENABLED: 'false',
};

const migrate = spawnSync(process.execPath, [join(root, 'node_modules', 'prisma', 'build', 'index.js'), 'migrate', 'deploy'], { cwd: root, env: testEnv, stdio: 'inherit' });
if (migrate.status !== 0) throw new Error('The test database could not be set up.');

console.log(`\nTest gateway: http://127.0.0.1:${String(port)}  (data in ${dir})\nAllowed dashboards: ${origins.join(', ')}\nThe real gateway on 4100 is not touched. Stop with Ctrl+C.\n`);
const server = spawn(process.execPath, ['--import', 'tsx', join(root, 'src', 'server.ts')], { cwd: root, env: testEnv, stdio: 'inherit' });
server.on('exit', (code) => process.exit(code ?? 0));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => server.kill(signal));
