import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BaileysEventMap, WAMessage } from '@whiskeysockets/baileys';
import pino from 'pino';

const FIXTURE_DIR = join(import.meta.dirname, '..', 'fixtures');

/**
 * Fixtures are redacted payloads captured from real Baileys 7.0.0 events in the M0 spike
 * (text replaced with "[redacted:N chars]", JIDs hashed). The cast is the test boundary:
 * the JSON came from these exact types.
 */
export function loadMessageFixture(name: string): WAMessage {
  return JSON.parse(readFileSync(join(FIXTURE_DIR, name), 'utf8')) as WAMessage;
}

export function loadHistoryFixture(name: string): BaileysEventMap['messaging-history.set'] {
  return JSON.parse(readFileSync(join(FIXTURE_DIR, name), 'utf8')) as BaileysEventMap['messaging-history.set'];
}

/** Hand-written payloads for events not yet captured live. Test names say "synthetic". */
export function syntheticMessage(overrides: {
  remoteJid: string;
  remoteJidAlt?: string;
  id?: string | null;
  fromMe?: boolean;
  participant?: string;
  participantAlt?: string;
  timestamp?: number | { toNumber: () => number };
  message: WAMessage['message'];
}): WAMessage {
  return {
    key: {
      remoteJid: overrides.remoteJid,
      remoteJidAlt: overrides.remoteJidAlt,
      fromMe: overrides.fromMe ?? false,
      id: overrides.id === undefined ? `SYNTH${Math.random().toString(16).slice(2, 12).toUpperCase()}` : overrides.id,
      participant: overrides.participant,
      participantAlt: overrides.participantAlt,
    },
    messageTimestamp: overrides.timestamp ?? 1_764_684_000,
    message: overrides.message,
  } as WAMessage;
}

export const silentLogger = pino({ level: 'silent' });
