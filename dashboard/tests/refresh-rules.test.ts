import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BROWSER_REFRESH_MS, CATCH_UP_AFTER_MS, SERVER_REFRESH_AFTER_MS, shouldCatchUp, shouldRefreshServer } from '@/lib/refresh-rules';

/** An open tab must not call our server (Vercel function time, the free database) every minute for nothing. */

describe('when the open dashboard re-reads things', () => {
  it('refreshes gateway data in the browser every minute, and the server parts only after ten minutes', () => {
    expect(BROWSER_REFRESH_MS).toBe(60_000);
    expect(SERVER_REFRESH_AFTER_MS).toBe(10 * 60_000);
    expect(shouldRefreshServer(0)).toBe(false);
    expect(shouldRefreshServer(BROWSER_REFRESH_MS)).toBe(false);
    expect(shouldRefreshServer(SERVER_REFRESH_AFTER_MS - 1)).toBe(false);
    expect(shouldRefreshServer(SERVER_REFRESH_AFTER_MS)).toBe(true);
  });

  it('catches the browser data up at once when a tab comes back after more than ten seconds', () => {
    expect(shouldCatchUp(CATCH_UP_AFTER_MS)).toBe(false);
    expect(shouldCatchUp(CATCH_UP_AFTER_MS + 1)).toBe(true);
  });

  it('keeps the minute timer to browser reads: only the return path may call router.refresh', () => {
    const source = readFileSync(join(import.meta.dirname, '..', 'src', 'components', 'auto-refresh.tsx'), 'utf8');
    // The only server refresh sits behind shouldRefreshServer, never inside the interval.
    expect(source.match(/router\.refresh\(\)/g)?.length).toBe(1);
    const timer = source.slice(source.indexOf('setInterval'), source.indexOf('BROWSER_REFRESH_MS);'));
    expect(timer).not.toContain('router.refresh');
    expect(source.slice(source.indexOf('shouldRefreshServer('))).toContain('router.refresh()');
  });
});
