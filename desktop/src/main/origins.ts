import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The hosted dashboard's addresses: its main address first (the website the agent works for, see accountUrl), then
 * the older Vercel address, which redirects its pages to the main one but is kept so a browser paired there before
 * the move still works. Every copy of the app lets these sites pair without anyone writing a settings file. Pairing
 * still needs the code shown in this app's window.
 */
export const HOSTED_DASHBOARD_ORIGINS: readonly string[] = ['https://jobgateway.dav3exe.dev', 'https://job-gateway-one.vercel.app'];

/**
 * The website whose signed-in accounts the gateway's agent works for (M1-A): the agent key is refused until the
 * owner signs in there. Only a copy run from source may point elsewhere (JOB_GATEWAY_ACCOUNT_URL), to test against
 * a dashboard on this computer.
 */
export function accountUrl(runFromSource: boolean): string {
  const other = runFromSource ? process.env.JOB_GATEWAY_ACCOUNT_URL : undefined;
  return other && isDashboardOrigin(other) ? other : (HOSTED_DASHBOARD_ORIGINS[0] ?? '');
}

/** The dashboard's dev server (`npm run dev` in dashboard/). Allowed only when the app runs from source, never in an installer. */
export const LOCAL_DEV_DASHBOARD_ORIGIN = 'http://127.0.0.1:4200';

/** The gateway's own rule (src/config/env.ts): an exact origin, https, or http only on this computer. A bad one would stop it starting. */
export function isDashboardOrigin(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  if (url.origin !== value) return false;
  return url.protocol === 'https:' || (url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname));
}

/** Extra origins from `settings.json` in the data folder (`{ "dashboardOrigins": [...] }`); anything else in it is ignored. */
function settingsOrigins(dataDir: string): string[] {
  const file = join(dataDir, 'settings.json');
  if (!existsSync(file)) return [];
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
    const origins = typeof parsed === 'object' && parsed !== null && 'dashboardOrigins' in parsed ? parsed.dashboardOrigins : [];
    return Array.isArray(origins) ? origins.filter((origin): origin is string => typeof origin === 'string') : [];
  } catch {
    return [];
  }
}

/** Websites allowed to pair with this gateway: the hosted dashboard, the dev server when run from source, and settings.json. */
export function dashboardOrigins(dataDir: string, runFromSource: boolean): string[] {
  const all = [...HOSTED_DASHBOARD_ORIGINS, ...(runFromSource ? [LOCAL_DEV_DASHBOARD_ORIGIN] : []), ...settingsOrigins(dataDir)];
  return [...new Set(all)].filter(isDashboardOrigin);
}
