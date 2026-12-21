import type { DbClient } from '@/lib/db';

/** The site_settings row that holds maintenance mode (lib/maintenance.ts). */
const KEY = 'maintenance';

export interface MaintenanceState {
  on: boolean;
  /** When an admin last turned it on or off; null if nobody ever has. */
  changedAt: string | null;
}

export async function readMaintenance(db: DbClient): Promise<MaintenanceState> {
  const row = await db.siteSetting.findUnique({ where: { key: KEY }, select: { value: true, updatedAt: true } });
  return { on: row?.value === 'on', changedAt: row ? row.updatedAt.toISOString() : null };
}

export async function setMaintenance(db: DbClient, on: boolean, adminId: string): Promise<MaintenanceState> {
  const value = on ? 'on' : 'off';
  const row = await db.siteSetting.upsert({
    where: { key: KEY },
    create: { key: KEY, value, updatedBy: adminId },
    update: { value, updatedBy: adminId },
    select: { value: true, updatedAt: true },
  });
  return { on: row.value === 'on', changedAt: row.updatedAt.toISOString() };
}
