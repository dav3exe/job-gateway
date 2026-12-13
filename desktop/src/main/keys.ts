import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { safeStorage } from 'electron';

export interface GatewayKeys {
  /** The owner key: only this app uses it, to show what the gateway reads. */
  apiKey: string;
  /** The key the owner gives their AI agent. */
  agentApiKey: string;
  /** Encrypts WhatsApp, Telegram and inbox logins in the gateway's database. */
  encryptionKey: string;
}

const FILE = 'keys.bin';

function isKeys(value: unknown): value is GatewayKeys {
  return (
    typeof value === 'object' &&
    value !== null &&
    'apiKey' in value &&
    typeof value.apiKey === 'string' &&
    'agentApiKey' in value &&
    typeof value.agentApiKey === 'string' &&
    'encryptionKey' in value &&
    typeof value.encryptionKey === 'string'
  );
}

/**
 * The gateway's keys, made on first start and kept encrypted by the system keychain (Electron safeStorage:
 * DPAPI on Windows, Keychain on macOS). Where no keychain is available the file is still only readable by this user.
 */
export async function loadKeys(dir: string): Promise<GatewayKeys> {
  const file = join(dir, FILE);
  const encrypted = await safeStorage.isAsyncEncryptionAvailable();
  if (existsSync(file)) {
    const raw = readFileSync(file);
    let text = raw.toString('utf8');
    if (encrypted) {
      const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(raw);
      text = result;
      if (shouldReEncrypt) writeFileSync(file, await safeStorage.encryptStringAsync(text), { mode: 0o600 });
    }
    const parsed: unknown = JSON.parse(text);
    if (isKeys(parsed)) return parsed;
    throw new Error('The saved gateway keys are damaged. Delete all data to start again.');
  }
  const keys: GatewayKeys = {
    apiKey: randomBytes(32).toString('hex'),
    agentApiKey: randomBytes(32).toString('hex'),
    encryptionKey: randomBytes(32).toString('base64'),
  };
  await saveKeys(dir, keys);
  return keys;
}

/** Replaces the saved keys (an imported gateway's), encrypted the same way. */
export async function saveKeys(dir: string, keys: GatewayKeys): Promise<void> {
  const text = JSON.stringify(keys);
  const encrypted = await safeStorage.isAsyncEncryptionAvailable();
  writeFileSync(join(dir, FILE), encrypted ? await safeStorage.encryptStringAsync(text) : text, { mode: 0o600 });
}

export interface TelegramApp {
  apiId: number;
  apiHash: string;
}

const TELEGRAM_FILE = 'telegram-app.bin';

function isTelegramApp(value: unknown): value is TelegramApp {
  return (
    typeof value === 'object' &&
    value !== null &&
    'apiId' in value &&
    typeof value.apiId === 'number' &&
    'apiHash' in value &&
    typeof value.apiHash === 'string'
  );
}

/** The owner's Telegram API ID and hash (from my.telegram.org), kept encrypted like the keys. */
export async function loadTelegramApp(dir: string): Promise<TelegramApp | null> {
  const file = join(dir, TELEGRAM_FILE);
  if (!existsSync(file)) return null;
  const raw = readFileSync(file);
  const text = (await safeStorage.isAsyncEncryptionAvailable()) ? (await safeStorage.decryptStringAsync(raw)).result : raw.toString('utf8');
  const parsed: unknown = JSON.parse(text);
  return isTelegramApp(parsed) ? parsed : null;
}

export async function saveTelegramApp(dir: string, app: TelegramApp): Promise<void> {
  const text = JSON.stringify(app);
  const encrypted = await safeStorage.isAsyncEncryptionAvailable();
  writeFileSync(join(dir, TELEGRAM_FILE), encrypted ? await safeStorage.encryptStringAsync(text) : text, { mode: 0o600 });
}

export function forgetTelegramApp(dir: string): void {
  rmSync(join(dir, TELEGRAM_FILE), { force: true });
}
