import type { ActivityEntry } from '../shared/types.js';

/** Plainer words for the gateway's own log messages, where its wording is written for developers. */
const PLAIN: Record<string, string> = {
  'API listening': 'Gateway started',
  'Shutting down': 'Gateway stopping',
  'WhatsApp connection starting': 'Connecting to WhatsApp',
  'WhatsApp connected': 'WhatsApp connected',
  'WhatsApp connection closed, reconnecting': 'WhatsApp connection dropped, reconnecting',
  'Messages ingested': 'Read new messages from watched chats',
  'Media processed': 'Read images and voice notes',
  'Job posts detected': 'Found job posts',
  'Job alert emails read': 'Read job alert emails',
  'Browser pairing started': 'A browser asked to pair',
  'Browser paired': 'A browser was paired',
  'Paired browser removed': 'A paired browser was removed',
  'Wrong pairing code': 'A wrong pairing code was typed',
  'Chat app paused by the owner': 'Paused by you',
  'WhatsApp is waiting to be linked: open Link WhatsApp in the window': 'WhatsApp is waiting to be linked to your phone',
  'Retention sweep done': 'Removed old messages past their keep time',
  'Transcription is on but the speech models (Parakeet and the language check) are missing; run npm run models:download':
    'Voice notes are not turned into text yet: download the models above',
  'Semantic search is on but the model is missing; run npm run models:download': 'Search by meaning is off until the models are downloaded',
  'Semantic search is off: its model runtime (onnxruntime-node) has no build for this computer':
    'Search by meaning cannot run on this computer; everything else works',
};

/** Fields worth showing beside a message: counts, never text, names or ids. */
const COUNT_FIELDS = ['count', 'created', 'stored', 'downloaded', 'done', 'detected', 'jobs', 'deleted', 'appliedNow', 'chats'];

function levelOf(value: unknown): ActivityEntry['level'] {
  if (typeof value !== 'number') return 'info';
  if (value >= 50) return 'error';
  if (value >= 40) return 'warn';
  return 'info';
}

/**
 * One gateway log line (pino JSON) as an activity entry, or null for lines that are not log entries or are
 * debug noise. Only the message and counts are kept: message text, names and addresses never reach the window.
 */
export function toActivity(line: string): ActivityEntry | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || !('msg' in parsed) || typeof parsed.msg !== 'string') return null;
  const record = parsed as Record<string, unknown>;
  const level = typeof record.level === 'number' ? record.level : 30;
  if (level < 30) return null;
  const msg = parsed.msg;
  const counts = COUNT_FIELDS.flatMap((field) => {
    const value = record[field];
    return typeof value === 'number' && value > 0 ? [`${field} ${String(value)}`] : [];
  });
  const text = (PLAIN[msg] ?? msg) + (counts.length > 0 ? ` (${counts.join(', ')})` : '');
  const time = typeof record.time === 'number' ? new Date(record.time) : new Date();
  return { at: time.toISOString(), level: levelOf(record.level), text };
}
