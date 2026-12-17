import type { Db, DbClient } from '@/lib/db';
import { raiseSyncFlag } from '@/lib/sync-flag';
import { ownerChange } from '@/services/website-changes.service';
import { getSource } from '@/services/website-sources.service';
import { findJob } from '@/services/website-jobs.service';
import type { SyncAction } from '@/shared/sync.schema';

type SiteAction = Extract<SyncAction, { kind: `site.${string}` }>;
type JobAction = Exclude<SyncAction, SiteAction | { kind: 'instructions' }>;
type WithoutUrl<T> = T extends unknown ? Omit<T, 'url'> : never;

/** Does what the owner asked, and when a gateway holds the data, notes it and says that something waits for it. */
export async function change<T>(db: Db, userId: string, actionOf: SyncAction | ((db: DbClient) => Promise<SyncAction>), act: (db: DbClient) => Promise<T>): Promise<T> {
  const { result, recorded } = await ownerChange(db, userId, typeof actionOf === 'function' ? actionOf : () => Promise.resolve(actionOf), act);
  if (recorded) raiseSyncFlag(userId);
  return result;
}

export const changeJob = <T>(db: Db, userId: string, id: string, action: WithoutUrl<JobAction>, act: (db: DbClient) => Promise<T>): Promise<T> =>
  change(db, userId, async (tx) => ({ ...action, url: (await findJob(tx, userId, id)).url }) as JobAction, act);

export const changeSite = <T>(db: Db, userId: string, id: string, action: WithoutUrl<SiteAction>, act: (db: DbClient) => Promise<T>): Promise<T> =>
  change(db, userId, async (tx) => ({ ...action, url: (await getSource(tx, userId, id)).url }) as SiteAction, act);
