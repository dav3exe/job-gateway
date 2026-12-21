import { NextResponse } from 'next/server';
import { storedMaintenance } from '@/lib/maintenance-state';

/** Asked for on each call, never while the site is built (there is no database then). */
export const dynamic = 'force-dynamic';

/**
 * Whether an admin has turned maintenance mode on, for proxy.ts. Open: it says nothing about anyone. Answered from
 * Next.js's cache (lib/maintenance-state.ts), so the database is read only after a change.
 */
export async function GET() {
  const { on } = await storedMaintenance();
  return NextResponse.json({ on }, { headers: { 'Cache-Control': 'no-store' } });
}
