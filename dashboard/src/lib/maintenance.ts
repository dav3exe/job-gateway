/**
 * Maintenance mode: while it is on, every page shows /maintenance and every API route proxy.ts covers answers 503,
 * so nobody downloads, signs up or saves anything while an update is half done. Admins still reach /admin, and
 * Google sign-in so they can get there. An admin turns it on and off on /admin (stored in the database, read through
 * GET /api/maintenance); MAINTENANCE_MODE=1 in the host's settings forces it on, for when the database cannot be reached.
 * No Node-only or server-only imports: proxy.ts uses this file.
 */
export function maintenanceOn(value: string | undefined = process.env.MAINTENANCE_MODE): boolean {
  return ['1', 'true', 'on', 'yes'].includes(value?.trim().toLowerCase() ?? '');
}

export const MAINTENANCE_PATH = '/maintenance';
/** The open route that says whether it is on (app/api/maintenance/route.ts). proxy.ts leaves it alone. */
export const MAINTENANCE_STATE_PATH = '/api/maintenance';
/** How long a caller is asked to wait before trying again, in seconds. */
export const MAINTENANCE_RETRY_AFTER = '600';

/** What still works while it is on: the maintenance page, the admin area (it checks for an admin itself) and Google sign-in. */
export function openDuringMaintenance(path: string): boolean {
  return (
    path === MAINTENANCE_PATH ||
    path === '/admin' ||
    path.startsWith('/admin/') ||
    path === '/api/auth/google/start' ||
    path === '/api/auth/google/callback'
  );
}

/** How long proxy.ts keeps the answer before asking again, per server instance. */
const REMEMBER_MS = 10_000;
let remembered: { on: boolean; until: number } | null = null;

/**
 * Whether an admin has turned it on, as GET /api/maintenance says on this site. That route answers from Next.js's cache,
 * so the database is read only after a change. Any failure counts as off: a broken check must not shut everyone out.
 */
export async function maintenanceFromSite(origin: string, now = Date.now(), fetcher: typeof fetch = fetch): Promise<boolean> {
  if (remembered && remembered.until > now) return remembered.on;
  let on = false;
  try {
    const response = await fetcher(new URL(MAINTENANCE_STATE_PATH, origin), { cache: 'no-store', signal: AbortSignal.timeout(3000) });
    if (response.ok) {
      const body: unknown = await response.json();
      on = typeof body === 'object' && body !== null && 'on' in body && body.on === true;
    }
  } catch {
    on = false;
  }
  remembered = { on, until: now + REMEMBER_MS };
  return on;
}

/** For the tests: forget the remembered answer. */
export function forgetMaintenanceAnswer(): void {
  remembered = null;
}
