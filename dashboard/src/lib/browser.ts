/** The browser's own name from its user agent, or null when it is none of these. */
function browserOf(agent: string): string | null {
  return /Edg\//.test(agent) ? 'Edge' : /OPR\//.test(agent) ? 'Opera' : /Firefox\//.test(agent) ? 'Firefox' : /Chrome\//.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : null;
}

/** "Chrome on Windows": how this browser is listed in the gateway's window, so the owner can tell browsers apart. */
export function browserName(agent: string): string {
  const browser = browserOf(agent) ?? 'A browser';
  const system = /Windows/.test(agent) ? 'Windows' : /Mac OS X/.test(agent) ? 'macOS' : /Android/.test(agent) ? 'Android' : /iPhone|iPad/.test(agent) ? 'iOS' : /Linux/.test(agent) ? 'Linux' : null;
  return system ? `${browser} on ${system}` : browser;
}

/**
 * Whether the dashboard supports this browser: Chrome and Edge only for now (decided 13 Dec 2026). Safari does not
 * let an https page call the gateway on http://127.0.0.1. Browsers that present themselves as Chrome (Brave) pass.
 */
export function isSupportedBrowser(agent: string): boolean {
  const browser = browserOf(agent);
  return browser === 'Chrome' || browser === 'Edge';
}
