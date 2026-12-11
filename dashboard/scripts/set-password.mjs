// Asks for the dashboard password twice (typing is hidden) and stores its bcrypt hash in .env.local.
// The password itself is never written anywhere.
import bcrypt from 'bcryptjs';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { stdin, stdout } from 'node:process';

const target = join(import.meta.dirname, '..', '.env.local');
if (!existsSync(target)) {
  console.error('Run npm run setup-env first (on Windows PowerShell: npm.cmd run setup-env).');
  process.exit(1);
}

// Typing is hidden, which needs a real terminal (an AI agent's shell has none).
if (!stdin.isTTY) {
  console.error('The password is typed with hidden characters, so this needs a terminal of your own. Run npm run set-password (npm.cmd in PowerShell) in the dashboard folder there.');
  process.exit(1);
}

function askHidden(question) {
  return new Promise((resolve) => {
    stdout.write(question);
    let value = '';
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    const onData = (char) => {
      if (char === '\r' || char === '\n') {
        stdin.setRawMode(false);
        stdin.pause();
        stdin.off('data', onData);
        stdout.write('\n');
        resolve(value);
      } else if (char === '\u0003') {
        process.exit(130);
      } else if (char === '\u007f' || char === '\b') {
        value = value.slice(0, -1);
      } else {
        value += char;
      }
    };
    stdin.on('data', onData);
  });
}

const first = await askHidden('New dashboard password (at least 10 characters): ');
if (first.length < 10) {
  console.error('Too short. Use at least 10 characters.');
  process.exit(1);
}
const second = await askHidden('Type it again: ');
if (first !== second) {
  console.error('The two entries do not match. Nothing was changed.');
  process.exit(1);
}

const hash = Buffer.from(await bcrypt.hash(first, 12), 'utf8').toString('base64');
const lines = readFileSync(target, 'utf8').split(/\r?\n/).filter((line) => line && !line.startsWith('DASHBOARD_PASSWORD_HASH_B64='));
lines.push(`DASHBOARD_PASSWORD_HASH_B64=${hash}`);
writeFileSync(target, `${lines.join('\n')}\n`, { mode: 0o600 });
console.log('Password saved. Restart the dashboard if it is running.');
