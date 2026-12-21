'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { describeError } from '@/lib/api-response';
import { db } from '@/lib/db';
import { databaseUrl } from '@/lib/env';
import { maintenanceChanged } from '@/lib/maintenance-state';
import { requireAdmin } from '@/lib/session';
import { setMaintenance } from '@/services/maintenance.service';

export type MaintenanceActionResult = { ok: true; on: boolean } | { ok: false; message: string };

/** Turns maintenance mode on or off for everyone but admins. The admin check comes first, outside the try. */
export async function setMaintenanceAction(on: boolean): Promise<MaintenanceActionResult> {
  const { userId } = await requireAdmin();
  try {
    const state = await setMaintenance(db(databaseUrl()), z.boolean().parse(on), userId);
    maintenanceChanged();
    revalidatePath('/admin');
    return { ok: true, on: state.on };
  } catch (error) {
    return { ok: false, message: describeError(error, on ? 'Turning maintenance mode on' : 'Turning maintenance mode off').message };
  }
}
