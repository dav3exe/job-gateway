import { describe, expect, it } from 'vitest';
import { safeReason } from '../../src/lib/errors.js';

describe('safeReason', () => {
  it('removes WhatsApp media URLs from error messages before they are logged or stored', () => {
    const error = new Error('Failed to fetch stream from https://mmg.whatsapp.net/v/t62.7117-24/893_n.enc?ccb=11-4&oh=01_Q5Aa&oe=69A');

    expect(safeReason(error)).toBe('Failed to fetch stream from [url]');
  });

  it('cuts long messages and handles non-errors', () => {
    expect(safeReason(new Error('x'.repeat(500)))).toHaveLength(200);
    expect(safeReason('just a string')).toBe('unknown error');
  });
});
