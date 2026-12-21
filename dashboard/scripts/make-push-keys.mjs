// Makes the keys notifications need and adds them to dashboard/.env.local, printing no secret:
// the VAPID pair that signs Web Push (NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY) and CRON_SECRET, which
// Vercel's daily cron sends. Never replaces a value that is already there: browsers signed up with the old
// VAPID key would stop getting notifications.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateVAPIDKeys } from 'web-push';

const target = join(import.meta.dirname, '..', '.env.local');
let text = existsSync(target) ? readFileSync(target, 'utf8') : '';
const has = (name) => new RegExp(`^${name}=.+$`, 'm').test(text);

/** Sets NAME=value: fills an empty `NAME=` line where it is, or adds the comment and line at the end. */
function put(name, value, comment) {
  if (has(name)) {
    console.log(`${name} is already set; kept.`);
    return;
  }
  const empty = new RegExp(`^${name}=\\s*$`, 'm');
  text = empty.test(text) ? text.replace(empty, `${name}=${value}`) : `${text.trimEnd()}${text ? '\n' : ''}${comment}\n${name}=${value}\n`;
  console.log(`Wrote ${name}.`);
}

if (!has('NEXT_PUBLIC_VAPID_PUBLIC_KEY') || !has('VAPID_PRIVATE_KEY')) {
  if (has('NEXT_PUBLIC_VAPID_PUBLIC_KEY') !== has('VAPID_PRIVATE_KEY')) {
    console.error('Only one VAPID key is set. Remove both lines and run this again.');
    process.exit(1);
  }
  const keys = generateVAPIDKeys();
  put('NEXT_PUBLIC_VAPID_PUBLIC_KEY', keys.publicKey, '# Web Push: the public half of the VAPID pair (made by npm run make-push-keys). Not secret.');
  put('VAPID_PRIVATE_KEY', keys.privateKey, '# Web Push: the private half. Secret.');
} else {
  console.log('The VAPID keys are already set; kept.');
}
put('CRON_SECRET', randomBytes(32).toString('base64url'), '# Sent by Vercel\'s daily cron to /api/cron/daily (made by npm run make-push-keys). Secret.');
writeFileSync(target, text, { mode: 0o600 });
console.log(`Saved ${target}.`);
