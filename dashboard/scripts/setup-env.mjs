// Creates dashboard/.env.local from the gateway's .env: the gateway URL and API key, plus a new
// session secret. Never overwrites values already set. The password is set separately (set-password).
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const target = join(root, '.env.local');
const gatewayEnv = join(root, '..', '.env');

const parse = (text) =>
  Object.fromEntries(
    text
      .split(/\r?\n/)
      .filter((line) => /^[A-Z0-9_]+=/.test(line))
      .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
  );

if (!existsSync(gatewayEnv)) {
  console.error('Gateway .env not found next to the dashboard folder. Set up the gateway first.');
  process.exit(1);
}
const gateway = parse(readFileSync(gatewayEnv, 'utf8'));
if (!gateway.API_KEY) {
  console.error('The gateway .env has no API_KEY.');
  process.exit(1);
}

const current = existsSync(target) ? parse(readFileSync(target, 'utf8')) : {};
const values = {
  GATEWAY_URL: current.GATEWAY_URL ?? `http://${gateway.HOST || '127.0.0.1'}:${gateway.PORT || '4100'}`,
  GATEWAY_API_KEY: current.GATEWAY_API_KEY ?? gateway.API_KEY,
  SESSION_SECRET: current.SESSION_SECRET ?? randomBytes(32).toString('base64url'),
  DASHBOARD_PASSWORD_HASH_B64: current.DASHBOARD_PASSWORD_HASH_B64 ?? '',
};

writeFileSync(target, `${Object.entries(values).map(([key, value]) => `${key}=${value}`).join('\n')}\n`, { mode: 0o600 });
console.log(`Wrote ${target}.${values.DASHBOARD_PASSWORD_HASH_B64 ? '' : ' Next: npm run set-password (on Windows PowerShell: npm.cmd run set-password)'}`);
