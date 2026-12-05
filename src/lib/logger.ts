import { Writable } from 'node:stream';
import pino, { type Logger } from 'pino';

const LEVELS: Record<number, string> = { 10: 'TRACE', 20: 'DEBUG', 30: 'INFO ', 40: 'WARN ', 50: 'ERROR', 60: 'FATAL' };
const HIDDEN = new Set(['level', 'time', 'pid', 'hostname', 'msg', 'err']);
const clock = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

function value(item: unknown): string {
  if (typeof item === 'string') return item;
  if (typeof item === 'number' || typeof item === 'boolean' || typeof item === 'bigint') return item.toString();
  if (item === null || item === undefined) return String(item);
  return JSON.stringify(item);
}

/**
 * One readable line per log entry: local date and time, level, message, then the details as
 * key=value. Errors add their message and the first line of their stack.
 */
export function formatLogLine(line: string): string {
  let entry: Record<string, unknown>;
  try {
    entry = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return line;
  }
  const time = typeof entry.time === 'number' ? clock.format(new Date(entry.time)).replace(',', '') : '';
  const level = typeof entry.level === 'number' ? (LEVELS[entry.level] ?? String(entry.level)) : '';
  const details = Object.entries(entry)
    .filter(([key]) => !HIDDEN.has(key))
    .map(([key, item]) => `${key}=${value(item)}`)
    .join('  ');
  let text = `${time}  ${level}  ${typeof entry.msg === 'string' ? entry.msg : ''}${details ? `  ${details}` : ''}`;
  const err = entry.err;
  if (err && typeof err === 'object') {
    const { message, stack } = err as { message?: unknown; stack?: unknown };
    if (typeof message === 'string') text += `\n    error: ${message.trim().split('\n').filter(Boolean).join(' ')}`;
    const at = typeof stack === 'string' ? stack.split('\n').find((part) => part.trim().startsWith('at ')) : undefined;
    if (at) text += `\n    ${at.trim()}`;
  }
  return `${text}\n`;
}

function readableStream(): Writable {
  return new Writable({
    write(chunk: Buffer, _encoding, done) {
      for (const line of chunk.toString('utf8').split('\n')) if (line.trim()) process.stdout.write(formatLogLine(line));
      done();
    },
  });
}

/**
 * App logger. Logs carry event names, counts and internal ids only.
 * The redact list is a safety net in case a message field is ever passed in by mistake.
 * Readable lines by default; LOG_FORMAT=json keeps pino's raw JSON lines for tools.
 */
export function createLogger(level: string, format: 'pretty' | 'json' = 'pretty'): Logger {
  const options = {
    level,
    redact: {
      paths: ['text', '*.text', 'jid', '*.jid', 'altJid', '*.altJid', 'remoteJid', '*.remoteJid', 'senderJid', '*.senderJid', 'name', '*.name'],
      censor: '[redacted]',
    },
  };
  return format === 'json' ? pino(options) : pino(options, readableStream());
}
