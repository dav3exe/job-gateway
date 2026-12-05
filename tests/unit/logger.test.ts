import { describe, expect, it } from 'vitest';
import { formatLogLine } from '../../src/lib/logger.js';

describe('formatLogLine', () => {
  it('shows local time, level, message and details instead of raw JSON', () => {
    const time = new Date(2026, 11, 5, 11, 42, 10).getTime();
    const line = formatLogLine(JSON.stringify({ level: 30, time, pid: 1, hostname: 'pc', msg: 'WhatsApp connected', newLogin: false }));

    expect(line).toBe('Sat 5 Dec 11:42:10  INFO   WhatsApp connected  newLogin=false\n');
  });

  it('adds the error message and where it happened', () => {
    const line = formatLogLine(
      JSON.stringify({ level: 50, time: 0, msg: 'Telegram could not start', err: { message: 'AUTH_KEY_UNREGISTERED', stack: 'Error: AUTH_KEY_UNREGISTERED\n    at start (adapter.ts:10:5)' } }),
    );

    expect(line).toContain('ERROR  Telegram could not start');
    expect(line).toContain('\n    error: AUTH_KEY_UNREGISTERED');
    expect(line).toContain('\n    at start (adapter.ts:10:5)');
  });

  it('passes through lines that are not JSON', () => {
    expect(formatLogLine('plain text')).toBe('plain text');
  });
});
