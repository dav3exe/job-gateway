// Makes the key that signs account links (ACCOUNT_LINK_PRIVATE_KEY) and adds it to dashboard/.env.local.
// Prints only the public half. Never replaces a key that is already there: gateways trust the old one.
import { createPrivateKey, createPublicKey, generateKeyPairSync } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const target = join(import.meta.dirname, '..', '.env.local');
const NAME = 'ACCOUNT_LINK_PRIVATE_KEY';
const text = existsSync(target) ? readFileSync(target, 'utf8') : '';
const existing = new RegExp(`^${NAME}=(.+)$`, 'm').exec(text)?.[1]?.trim();

let key;
if (existing) {
  key = createPrivateKey({ key: Buffer.from(existing, 'base64'), format: 'der', type: 'pkcs8' });
  console.log(`${NAME} is already in ${target}; kept.`);
} else {
  key = generateKeyPairSync('ed25519').privateKey;
  const value = key.export({ type: 'pkcs8', format: 'der' }).toString('base64');
  const comment = '# Signs the notes that let a signed-in owner\'s gateway run their agent (Ed25519, PKCS8 DER, base64).\n# Made by npm run make-link-key. The same value goes in Vercel for production. Secret.';
  const rest = text.split(/\r?\n/).filter((line) => !line.startsWith(`${NAME}=`)).join('\n').trimEnd();
  writeFileSync(target, `${rest}${rest ? '\n' : ''}${comment}\n${NAME}=${value}\n`, { mode: 0o600 });
  console.log(`Wrote ${NAME} to ${target}.`);
}
console.log(`Public key: ${createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('base64')}`);
