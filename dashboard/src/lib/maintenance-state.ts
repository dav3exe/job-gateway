import 'server-only';
import { revalidateTag, unstable_cache } from 'next/cache';
import { readMaintenance, type MaintenanceState } from '@/services/maintenance.service';
import { db } from './db';
import { authMode, databaseUrl } from './env';
import { maintenanceOn } from './maintenance';

const TAG = 'maintenance';
const OFF: MaintenanceState = { on: false, changedAt: null };

/**
 * The admin's switch, kept in Next.js's cache until it changes, so the many calls proxy.ts makes (every gateway's
 * check-ins included) never wake the database. Keep the cached function as it is: its text is part of the cache key.
 */
const cachedMaintenance = unstable_cache(() => readMaintenance(db(databaseUrl())), ['maintenance-state'], { tags: [TAG] });

/** The switch as stored; off with one password (no database) or when the database cannot be read. */
export async function storedMaintenance(): Promise<MaintenanceState> {
  if (authMode() !== 'accounts') return OFF;
  try {
    return await cachedMaintenance();
  } catch (error) {
    console.error('Reading maintenance mode failed:', error instanceof Error ? error.name : 'an unknown error');
    return OFF;
  }
}

/** On by the admin's switch or by MAINTENANCE_MODE. */
export async function isUnderMaintenance(): Promise<boolean> {
  return maintenanceOn() || (await storedMaintenance()).on;
}

/** Only after the change is stored. */
export function maintenanceChanged(): void {
  revalidateTag(TAG, { expire: 0 });
}
