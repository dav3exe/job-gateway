import 'server-only';
import { cookies } from 'next/headers';

/**
 * "Hide checklist" is remembered in this browser only: one owner, one computer, so a cookie is enough
 * and the gateway needs no new setting. Clearing cookies or another browser shows the checklist again.
 */
export const SETUP_HIDDEN_COOKIE = 'setup_hidden';

export async function isSetupHidden(): Promise<boolean> {
  return (await cookies()).get(SETUP_HIDDEN_COOKIE)?.value === '1';
}
