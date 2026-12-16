import { describe, expect, it } from 'vitest';
import { browserName, isSupportedBrowser } from '@/lib/browser';

const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)';
const CHROME = 'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';

describe('isSupportedBrowser and browserName', () => {
  it.each([
    ['Chrome on macOS', `${MAC} ${CHROME}`, true],
    ['Chrome on Windows', `${WINDOWS} ${CHROME}`, true],
    ['Edge on macOS', `${MAC} ${CHROME} Edg/143.0.0.0`, true],
    ['Edge on Windows', `${WINDOWS} ${CHROME} Edg/143.0.0.0`, true],
    ['Safari on macOS', `${MAC} AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15`, false],
    ['Firefox on macOS', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:145.0) Gecko/20100101 Firefox/145.0', false],
    ['Opera on Windows', `${WINDOWS} ${CHROME} OPR/124.0.0.0`, false],
    ['A browser', 'curl/8.7.1', false],
  ])('%s', (name, agent, supported) => {
    expect(browserName(agent)).toBe(name);
    expect(isSupportedBrowser(agent)).toBe(supported);
  });
});
