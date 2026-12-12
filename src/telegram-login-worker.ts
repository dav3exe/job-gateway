/**
 * Links Telegram from the desktop app, like `npm run telegram:login` but through the app's window: the QR code
 * and the two-step password prompt go to the window over the process channel, the password comes back the
 * same way, and only the resulting session is kept, encrypted in the database. Nothing is printed or logged.
 * Run by the app with the data folder as working folder and the gateway's environment.
 */
import { loadEnv } from './config/env.js';
import { desktopPort, type DesktopMessage } from './lib/desktop-port.js';
import { createPrismaClient } from './lib/prisma.js';
import { qrSvg } from './lib/qr-svg.js';
import { saveTelegramSession, telegramClient } from './telegram/telegram-adapter.js';

const port = desktopPort();
if (!port) {
  console.error('This runs inside the desktop app. From a terminal, use: npm run telegram:login');
  process.exit(1);
}
const send = (message: DesktopMessage) => {
  port.postMessage(message);
};

/** Waiting for the window to send the password. */
let passwordWaiter: ((password: string) => void) | null = null;
port.on('message', ({ data }) => {
  if (typeof data !== 'object' || data === null || !('type' in data) || data.type !== 'telegram-password') return;
  if (!('password' in data) || typeof data.password !== 'string') return;
  passwordWaiter?.(data.password);
  passwordWaiter = null;
});

const env = loadEnv();
let exitCode = 0;
if (!env.TELEGRAM_API_ID || !env.TELEGRAM_API_HASH) {
  send({ type: 'telegram-failed', message: 'The API ID and API hash are missing.' });
  exitCode = 1;
} else {
  const prisma = createPrismaClient(env.DATABASE_URL);
  const client = telegramClient({ apiId: env.TELEGRAM_API_ID, apiHash: env.TELEGRAM_API_HASH });
  let wrong = false;
  try {
    const me = await client.start({
      // Telegram refreshes the code about every 30 s; each new one replaces the last in the window.
      qrCodeHandler: (url: string) => {
        send({ type: 'telegram-qr', svg: qrSvg(url) });
      },
      password: async () => {
        const hint = await client.getPasswordHint().catch(() => null);
        send({ type: 'telegram-password', hint: hint ?? null, wrong });
        return new Promise<string>((resolve) => {
          passwordWaiter = resolve;
        });
      },
      invalidCodeCallback: (type) => {
        if (type === 'password') wrong = true;
      },
    });
    await saveTelegramSession(prisma, Buffer.from(env.AUTH_ENCRYPTION_KEY, 'base64'), await client.exportSession());
    send({ type: 'telegram-linked', name: me.displayName });
  } catch (error) {
    // Telegram's own wording (for example an expired QR code); never the password.
    send({ type: 'telegram-failed', message: error instanceof Error ? error.message.slice(0, 200) : 'unknown error' });
    exitCode = 1;
  } finally {
    await client.destroy().catch(() => undefined);
    await prisma.$disconnect();
  }
}
setTimeout(() => process.exit(exitCode), 200);
