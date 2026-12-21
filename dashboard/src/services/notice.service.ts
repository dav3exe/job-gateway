import { ApiError } from '@/lib/api-error';
import type { DbClient } from '@/lib/db';
import { NOTICE_DAYS, type NoticeForm } from '@/schemas/notice.schema';

/**
 * Notices from the admins to every connected agent (docs/plans/skills-and-admin.md, A2). Each gateway asks for the live
 * ones and works out which are new to it, so nothing here knows who has read what. Callers check who is asking.
 */

/** The most that can be live at once. Gateways refuse a longer list (src/schemas/notice.schema.ts there). */
export const MAX_LIVE_NOTICES = 20;
/** Ended ones kept in sight on the admin page. */
const ENDED_SHOWN = 5;
const DAY_MS = 24 * 60 * 60_000;

/** What every gateway gets: the same answer for all of them. */
export interface PublicNotice {
  id: string;
  title: string;
  body: string;
  postedAt: string;
  expiresAt: string | null;
}

export interface NoticeItem extends PublicNotice {
  withdrawnAt: string | null;
}

const fields = { id: true, title: true, body: true, createdAt: true, expiresAt: true, withdrawnAt: true } as const;
const newestFirst = [{ createdAt: 'desc' }, { id: 'desc' }] as const;
const live = (now: Date) => ({ withdrawnAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] });

interface Row {
  id: string;
  title: string;
  body: string;
  createdAt: Date;
  expiresAt: Date | null;
}
const toPublic = ({ id, title, body, createdAt, expiresAt }: Row): PublicNotice => ({
  id,
  title,
  body,
  postedAt: createdAt.toISOString(),
  expiresAt: expiresAt?.toISOString() ?? null,
});
const toItem = (row: Row & { withdrawnAt: Date | null }): NoticeItem => ({ ...toPublic(row), withdrawnAt: row.withdrawnAt?.toISOString() ?? null });

/** The live notices, newest first. */
export async function liveNotices(db: DbClient, now = new Date()): Promise<PublicNotice[]> {
  const rows = await db.notice.findMany({ where: live(now), select: fields, orderBy: [...newestFirst], take: MAX_LIVE_NOTICES });
  return rows.map(toPublic);
}

/** For the admin page: the live ones, and the last few that ended or were withdrawn. */
export async function listNotices(db: DbClient, now = new Date()): Promise<{ live: NoticeItem[]; ended: NoticeItem[] }> {
  const [current, ended] = await Promise.all([
    db.notice.findMany({ where: live(now), select: fields, orderBy: [...newestFirst] }),
    db.notice.findMany({ where: { NOT: live(now) }, select: fields, orderBy: [...newestFirst], take: ENDED_SHOWN }),
  ]);
  return { live: current.map(toItem), ended: ended.map(toItem) };
}

export async function postNotice(db: DbClient, adminId: string, { title, body, length }: NoticeForm, now = new Date()): Promise<string> {
  if ((await db.notice.count({ where: live(now) })) >= MAX_LIVE_NOTICES) {
    throw new ApiError(409, 'CONFLICT', `Agents can be shown ${String(MAX_LIVE_NOTICES)} notices at once. Withdraw an old one first.`);
  }
  const days = NOTICE_DAYS[length];
  const row = await db.notice.create({
    data: { title, body, createdBy: adminId, createdAt: now, expiresAt: days === null ? null : new Date(now.getTime() + days * DAY_MS) },
    select: { id: true },
  });
  return row.id;
}

export async function withdrawNotice(db: DbClient, id: string, now = new Date()): Promise<void> {
  const { count } = await db.notice.updateMany({ where: { id, ...live(now) }, data: { withdrawnAt: now } });
  if (count === 0) throw new ApiError(409, 'CONFLICT', 'This notice has already ended. Reload the page.');
}

/** A live notice as an agent without a gateway sees it: with when its account's agent marked it read. */
export interface AgentNotice extends PublicNotice {
  readAt: string | null;
}

/**
 * The live notices for one account's agent, newest first, as a gateway gives its own agent (list_notices): only the
 * unread ones unless `unread` is false. The account comes from the agent's key.
 */
export async function noticesForAgent(db: DbClient, userId: string, { unread = true } = {}, now = new Date()): Promise<AgentNotice[]> {
  const rows = await db.notice.findMany({
    where: { ...live(now), ...(unread ? { reads: { none: { userId } } } : {}) },
    select: { ...fields, reads: { where: { userId }, select: { readAt: true } } },
    orderBy: [...newestFirst],
    take: MAX_LIVE_NOTICES,
  });
  return rows.map((row) => ({ ...toPublic(row), readAt: row.reads[0]?.readAt.toISOString() ?? null }));
}

/** The account's agent read a live notice; marking it again keeps the first time. 404 for one that is not live. */
export async function markNoticeRead(db: DbClient, userId: string, noticeId: string, now = new Date()): Promise<AgentNotice> {
  const notice = await db.notice.findFirst({ where: { id: noticeId, ...live(now) }, select: fields });
  if (!notice) throw new ApiError(404, 'NOT_FOUND', 'No live notice has that id.');
  const read = await db.noticeRead.upsert({
    where: { userId_noticeId: { userId, noticeId } },
    create: { userId, noticeId, readAt: now },
    update: {},
    select: { readAt: true },
  });
  return { ...toPublic(notice), readAt: read.readAt.toISOString() };
}
