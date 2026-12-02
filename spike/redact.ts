import { createHmac, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import {
  isJidBroadcast,
  isJidGroup,
  isJidNewsletter,
  isJidStatusBroadcast,
  isLidUser,
  isPnUser,
} from '@whiskeysockets/baileys';

export type JidKind = 'pn' | 'lid' | 'group' | 'newsletter' | 'status' | 'broadcast' | 'other' | 'none';

// Fields whose values are message content or personal metadata. Their values are never written out.
const SENSITIVE_KEYS = new Set([
  'conversation',
  'text',
  'caption',
  'pushName',
  'notify',
  'verifiedBizName',
  'verifiedName',
  'name',
  'subject',
  'desc',
  'description',
  'title',
  'body',
  'fileName',
  'displayName',
  'vcard',
  'matchedText',
  'canonicalUrl',
  'contentText',
  'footerText',
  'selectedDisplayText',
  'address',
  'comment',
  'url',
  'directPath',
  'thumbnailDirectPath',
  'staticUrl',
  'username',
  'remoteJidUsername',
  'participantUsername',
  'optionName',
  'status',
  'imgUrl',
  'thumbnailUrl',
  // Media download handles: not personal, but they grant access to content.
  'encHandle',
  'nonce',
  'mediaKey',
]);

// Numeric fields that are personal data (a shared location). Other numbers (timestamps, counts, enums) are kept.
const SENSITIVE_NUMBER_KEYS = new Set(['degreesLatitude', 'degreesLongitude', 'accuracyInMeters']);

const JID_PATTERN = /[0-9A-Za-z.:_-]+@(s\.whatsapp\.net|hosted\.lid|lid|hosted|g\.us|newsletter|broadcast|c\.us)/g;
const PHONE_LIKE = /^\+?\d{7,}$/;
const MAX_DEPTH = 25;

interface LongLike {
  low: number;
  high: number;
  unsigned: boolean;
}

/**
 * Hashes identifiers with a salt kept in data/ so the same chat gets the same label across restarts,
 * which lets FINDINGS.md say "same group" without recording who it is.
 */
export class Redactor {
  private readonly salt: Buffer;

  constructor(saltPath: string) {
    if (existsSync(saltPath)) {
      this.salt = readFileSync(saltPath);
    } else {
      this.salt = randomBytes(32);
      writeFileSync(saltPath, this.salt, { mode: 0o600 });
    }
  }

  hash(value: string): string {
    return createHmac('sha256', this.salt).update(value).digest('hex').slice(0, 8);
  }

  /** "group#1a2b3c4d" style label for logs. Never the raw JID. */
  label(jid: string | null | undefined): string {
    const kind = classifyJid(jid);
    if (!jid) return kind;
    return `${kind}#${this.hash(jid)}`;
  }

  /** Deep copy of an event payload with content, names, URLs, binary data and identifiers removed. */
  redact(value: unknown, key = '', depth = 0, seen = new WeakSet<object>()): unknown {
    if (value === null || value === undefined) return value;
    if (depth > MAX_DEPTH) return '[max-depth]';

    if (typeof value === 'string') {
      if (SENSITIVE_KEYS.has(key)) return `[redacted:${String(value.length)} chars]`;
      if (PHONE_LIKE.test(value)) return '[digits]';
      return value.replace(JID_PATTERN, (_match, server: string) => `${this.hash(_match)}@${server}`);
    }
    if (typeof value === 'number') return SENSITIVE_NUMBER_KEYS.has(key) ? '[redacted:number]' : value;
    if (typeof value === 'boolean') return value;
    if (typeof value === 'bigint') return value.toString();
    if (value instanceof Uint8Array) return `[bytes:${String(value.length)}]`;
    if (typeof value !== 'object') return `[${typeof value}]`;

    if (isLongLike(value)) return longToNumber(value);
    // seen tracks ancestors only, so an object shared by two fields is copied twice, not marked circular.
    if (seen.has(value)) return '[circular]';
    seen.add(value);

    let output: unknown;
    if (Array.isArray(value)) {
      output = value.map((item: unknown) => this.redact(item, key, depth + 1, seen));
    } else {
      const fields: Record<string, unknown> = {};
      for (const [childKey, childValue] of Object.entries(value)) {
        if (typeof childValue === 'function') continue;
        fields[childKey] = this.redact(childValue, childKey, depth + 1, seen);
      }
      output = fields;
    }
    seen.delete(value);
    return output;
  }
}

export function classifyJid(jid: string | null | undefined): JidKind {
  if (!jid) return 'none';
  if (isJidGroup(jid)) return 'group';
  if (isJidNewsletter(jid)) return 'newsletter';
  if (isJidStatusBroadcast(jid)) return 'status';
  if (isJidBroadcast(jid)) return 'broadcast';
  if (isLidUser(jid)) return 'lid';
  if (isPnUser(jid)) return 'pn';
  return 'other';
}

function isLongLike(value: object): value is LongLike {
  return (
    'low' in value &&
    'high' in value &&
    'unsigned' in value &&
    typeof value.low === 'number' &&
    typeof value.high === 'number' &&
    typeof value.unsigned === 'boolean'
  );
}

function longToNumber(value: LongLike): number {
  // Timestamps are the only longs we expect, and they fit safely in a double.
  return value.high * 2 ** 32 + (value.low >>> 0);
}
