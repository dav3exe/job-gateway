/**
 * When the open dashboard re-reads things (see components/auto-refresh.tsx). Two kinds of read cost different things:
 * - gateway data is read in the browser from the owner's own gateway, which costs our server nothing, so it can be
 *   refreshed every minute;
 * - the server-rendered parts of a page (the session check, the Admin link's database lookup, the dismissed notes)
 *   run on Vercel and wake the free database every time, and hold no gateway data, so they are read again only
 *   when the owner comes back to a tab after a long while.
 */

/** Gateway data in the browser: refetched this often while the tab is visible. */
export const BROWSER_REFRESH_MS = 60_000;

/** Coming back to a tab: browser data is refetched at once when the tab was hidden for longer than this. */
export const CATCH_UP_AFTER_MS = 10_000;

/** The server-rendered parts are read again on coming back only when they are at least this old. */
export const SERVER_REFRESH_AFTER_MS = 10 * 60_000;

/** Whether coming back to a tab that was last refreshed `sinceBrowserMs` ago should refetch the gateway data now. */
export function shouldCatchUp(sinceBrowserMs: number): boolean {
  return sinceBrowserMs > CATCH_UP_AFTER_MS;
}

/** Whether the server-rendered parts are old enough to read again (a sign-in that expired is noticed here). */
export function shouldRefreshServer(sinceServerMs: number): boolean {
  return sinceServerMs >= SERVER_REFRESH_AFTER_MS;
}
