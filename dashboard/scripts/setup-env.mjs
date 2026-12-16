// Creates dashboard/.env.local with a new session secret. Never overwrites values already set. The password
// is set separately (set-password). The dashboard holds no gateway key: each browser pairs with the gateway
// and keeps its own secret, so a GATEWAY_API_KEY left from an older setup is dropped here.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const target = join(root, '.env.local');

const parse = (text) =>
  Object.fromEntries(
    text
      .split(/\r?\n/)
      .filter((line) => /^[A-Z0-9_]+=/.test(line))
      .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
  );

const current = existsSync(target) ? parse(readFileSync(target, 'utf8')) : {};
const kept = Object.fromEntries(Object.entries(current).filter(([key]) => key !== 'GATEWAY_URL' && key !== 'GATEWAY_API_KEY'));
const values = {
  ...kept,
  SESSION_SECRET: current.SESSION_SECRET ?? randomBytes(32).toString('base64url'),
  DASHBOARD_PASSWORD_HASH_B64: current.DASHBOARD_PASSWORD_HASH_B64 ?? '',
};

writeFileSync(target, `${Object.entries(values).map(([key, value]) => `${key}=${value}`).join('\n')}\n`, { mode: 0o600 });
console.log(`Wrote ${target}.${values.DASHBOARD_PASSWORD_HASH_B64 ? '' : ' Next: npm run set-password (on Windows PowerShell: npm.cmd run set-password)'}`);
