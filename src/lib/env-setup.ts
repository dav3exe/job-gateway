import { randomBytes } from 'node:crypto';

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
