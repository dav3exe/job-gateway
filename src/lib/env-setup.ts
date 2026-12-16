import { randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** The secrets `npm run setup` creates, each with the format the gateway checks in src/config/env.ts. */
export const GENERATED_KEYS = {
  AUTH_ENCRYPTION_KEY: () => randomBytes(32).toString('base64'),
  API_KEY: () => randomBytes(32).toString('base64url'),
  AGENT_API_KEY: () => randomBytes(32).toString('base64url'),
} as const;

export type GeneratedKey = keyof typeof GENERATED_KEYS;

/**
 * Fills each generated key whose line in the .env text is empty (`KEY=` with nothing after it) and
 * leaves every other line, and every key that already has a value, exactly as it was. Returns the new
 * text and the names (never the values) of the keys it filled.
 */
export function fillGeneratedKeys(text: string, generate: Record<GeneratedKey, () => string> = GENERATED_KEYS): { text: string; filled: GeneratedKey[] } {
  const filled: GeneratedKey[] = [];
  const lines = text.split(/(\r?\n)/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    for (const key of Object.keys(generate) as GeneratedKey[]) {
      if (line.trim() === `${key}=`) {
        lines[index] = `${key}=${generate[key]()}`;
        filled.push(key);
      }
    }
  }
  return { text: lines.join(''), filled };
}

/**
 * Step 1 of `npm run setup`: creates .env from .env.example when there is none, then fills the secret keys
 * that are still empty. Keys that already have a value are kept. Returns what to tell the person, which
 * names keys but never shows a value.
 */
export function prepareEnvFile(root: string, generate: Record<GeneratedKey, () => string> = GENERATED_KEYS): { created: boolean; filled: GeneratedKey[]; messages: string[] } {
  const envPath = join(root, '.env');
  const messages: string[] = [];
  const created = !existsSync(envPath);
  if (created) {
    copyFileSync(join(root, '.env.example'), envPath);
    messages.push('Created .env from .env.example.');
  }
  const { text, filled } = fillGeneratedKeys(readFileSync(envPath, 'utf8'), generate);
  if (filled.length > 0) {
    writeFileSync(envPath, text);
    messages.push(`Generated ${filled.join(', ')} (kept in .env, not shown).`);
  } else {
    messages.push('The secret keys were already set; left as they are.');
  }
  return { created, filled, messages };
}

/** The oldest Node.js the gateway runs on: Prisma 7 needs 22.12 on the 22 line, and Node 20 reached its end of life in April 2026. */
export const MINIMUM_NODE = { major: 22, minor: 12 } as const;

/**
 * Why this Node.js version is too old for the gateway, in words for the person, or null when it is new
 * enough. `version` is process.version, such as "v22.12.0".
 */
export function nodeVersionProblem(version: string): string | null {
  const match = /^v?(\d+)\.(\d+)/.exec(version);
  if (!match) return null;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  if (major > MINIMUM_NODE.major || (major === MINIMUM_NODE.major && minor >= MINIMUM_NODE.minor)) return null;
  const wanted = `${String(MINIMUM_NODE.major)}.${String(MINIMUM_NODE.minor)}`;
  return `This is Node.js ${version}; the gateway needs ${wanted} or newer. Install the LTS version from https://nodejs.org, open a new terminal, then run npm install and npm run setup again.`;
}
