import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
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
  const text = JSON.stringify(keys);
  writeFileSync(file, encrypted ? await safeStorage.encryptStringAsync(text) : text, { mode: 0o600 });
  return keys;
}
