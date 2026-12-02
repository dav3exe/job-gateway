import pino, { type Logger } from 'pino';

/**
 * App logger. Logs carry event names, counts and internal ids only.
 * The redact list is a safety net in case a message field is ever passed in by mistake.
 */
export function createLogger(level: string): Logger {
  return pino({
    level,
    redact: {
      paths: [
        'text',
        '*.text',
        'jid',
        '*.jid',
        'altJid',
        '*.altJid',
        'remoteJid',
        '*.remoteJid',
        'senderJid',
        '*.senderJid',
        'name',
        '*.name',
      ],
      censor: '[redacted]',
    },
  });
}
