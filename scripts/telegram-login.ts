/**
 * Logs the gateway in to Telegram as you (a user client) and stores the session encrypted in the
 * database, like the WhatsApp session. By default it shows a QR code: in the Telegram app open
 * Settings > Devices > Link Desktop Device and scan it. With `-- --phone` it asks for your phone
 * number and the login code Telegram sends into your app instead. Either way it then asks for your
 * two-step verification password if you use one. None of these are stored or printed: only the
 * resulting session is kept, encrypted with AUTH_ENCRYPTION_KEY.
 *
 * Needs TELEGRAM_API_ID and TELEGRAM_API_HASH in .env (create them at https://my.telegram.org,
 * "API development tools"). Run with the gateway stopped: npm.cmd run telegram:login
 */
import { createInterface } from 'node:readline/promises';
import qrcode from 'qrcode-terminal';
import { stdin, stdout } from 'node:process';
import { loadEnv } from '../src/config/env.js';
import { createPrismaClient } from '../src/lib/prisma.js';
import { saveTelegramSession, telegramClient } from '../src/telegram/telegram-adapter.js';

const env = loadEnv();
if (!env.TELEGRAM_API_ID || !env.TELEGRAM_API_HASH) {
  console.error('Set TELEGRAM_API_ID and TELEGRAM_API_HASH in .env first (from https://my.telegram.org, API development tools).');
  process.exit(1);
}

const rl = createInterface({ input: stdin, output: stdout });

/** Reads a line without echoing it, for the 2FA password. */
function askHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    stdout.write(question);
    let value = '';
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    const onData = (char: string) => {
      if (char === '\r' || char === '\n') {
        stdin.setRawMode(false);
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

const prisma = createPrismaClient(env.DATABASE_URL);
const key = Buffer.from(env.AUTH_ENCRYPTION_KEY, 'base64');
const client = telegramClient({ apiId: env.TELEGRAM_API_ID, apiHash: env.TELEGRAM_API_HASH });

try {
  const usePhone = process.argv.includes('--phone');
  const me = await client.start({
    ...(usePhone
      ? {
          phone: () => rl.question('Phone number with country code (e.g. +234...): '),
          code: () => rl.question('Login code Telegram just sent into your Telegram app: '),
        }
      : {
          // Telegram refreshes the QR about every 30 s; each new one is printed below the last.
          qrCodeHandler: (url: string) => {
            console.log('\nIn Telegram on your phone: Settings > Devices > Link Desktop Device, then scan this code:\n');
            qrcode.generate(url, { small: true });
          },
        }),
    password: () => askHidden('Two-step verification password (typing is hidden): '),
    invalidCodeCallback: (type) => {
      console.error(type === 'code' ? 'That code was not accepted. Try again.' : 'That password was not accepted. Try again.');
    },
  });
  await saveTelegramSession(prisma, key, await client.exportSession());
  console.log(`Telegram login saved for ${me.displayName}. Set TELEGRAM_ENABLED=true in .env and start the gateway.`);
} finally {
  rl.close();
  await client.destroy();
  await prisma.$disconnect();
}
