import type { Db, DbClient } from '@/lib/db';
import { raiseSyncFlag } from '@/lib/sync-flag';
import { noteChange } from '@/services/website-changes.service';
import { getSource, type Caller } from '@/services/website-sources.service';
import { createJob, findJob } from '@/services/website-jobs.service';
import type { CreateWebsiteJob } from '@/schemas/website-store.schema';
import type { SyncAction } from '@/shared/sync.schema';

type SiteAction = Extract<SyncAction, { kind: `site.${string}` }>;
type JobAction = Exclude<SyncAction, SiteAction | { kind: 'instructions' }>;
type WithoutUrl<T> = T extends unknown ? Omit<T, 'url'> : never;

/** Does what the owner or their agent asked, and when a gateway holds the data, notes it and says that something waits for it. */
export async function change<T>(
  db: Db,
  userId: string,
  actionOf: SyncAction | ((db: DbClient) => Promise<SyncAction | null>),
  act: (db: DbClient) => Promise<T>,
  by: Caller = 'owner',
): Promise<T> {
  const { result, recorded } = await noteChange(db, userId, by, typeof actionOf === 'function' ? actionOf : () => Promise.resolve(actionOf), act);
  if (recorded) raiseSyncFlag(userId);
  return result;
}

export const changeJob = <T>(db: Db, userId: string, id: string, action: WithoutUrl<JobAction>, act: (db: DbClient) => Promise<T>, by?: Caller): Promise<T> =>
  change(db, userId, async (tx) => ({ ...action, url: (await findJob(tx, userId, id)).url }) as JobAction, act, by);

export const changeSite = <T>(db: Db, userId: string, id: string, action: WithoutUrl<SiteAction>, act: (db: DbClient) => Promise<T>, by?: Caller): Promise<T> =>
  change(db, userId, async (tx) => ({ ...action, url: (await getSource(tx, userId, id)).url }) as SiteAction, act, by);

/** Saves a listing. One already stored changes nothing, so the gateway is not told of it. */
export const reportJob = (db: Db, userId: string, { url, sourceId, ...body }: CreateWebsiteJob, by: Caller) =>
  change(
    db,
    userId,
    async (tx) => {
      if (await tx.websiteJob.findUnique({ where: { userId_url: { userId, url } }, select: { id: true } })) return null;
      const siteUrl = sourceId ? (await getSource(tx, userId, sourceId)).url : null;
      return { kind: 'job.report', url, siteUrl, body: { ...body, postedAt: body.postedAt?.toISOString() } };
    },
    (tx) => createJob(tx, userId, { url, sourceId, ...body }, by),
    by,
  );
