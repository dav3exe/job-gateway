import 'server-only';
import { Prisma } from '@/generated/prisma/client';
import { ApiError } from '@/lib/api-error';
import type { DbClient } from '@/lib/db';
import { emailConfig, pushConfig } from '@/lib/notify-config';
import type { EmailKind } from '@/lib/unsubscribe-token';
import type { NotificationSettings, NotificationSettingsBody } from '@/schemas/notifications.schema';

/** One account's browsers that may get pushes; more than this and the oldest goes. */
export const MAX_BROWSERS = 10;

export async function getNotificationSettings(db: DbClient, userId: string): Promise<NotificationSettings> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { email: true, emailDrafts: true, emailDaily: true, emailNews: true, _count: { select: { pushSubscriptions: true } } } });
  if (!user) throw new ApiError(404, 'NOT_FOUND', 'Account not found.');
  return {
    email: { available: emailConfig() !== null, address: user.email, drafts: user.emailDrafts, daily: user.emailDaily, news: user.emailNews },
    push: { publicKey: pushConfig()?.publicKey ?? null, browsers: user._count.pushSubscriptions },
  };
}

export async function setEmailSettings(db: DbClient, userId: string, body: NotificationSettingsBody): Promise<NotificationSettings> {
  await db.user.updateMany({ where: { id: userId }, data: { emailDrafts: body.drafts, emailDaily: body.daily, emailNews: body.news } });
  if (!body.daily) await dropDailyCounts(db, userId);
  return getNotificationSettings(db, userId);
}

/** From an email's link, with no session: the token was checked by the caller. Unknown accounts change nothing. */
export async function turnOffEmails(db: DbClient, userId: string, kind: EmailKind): Promise<void> {
  const off = { drafts: { emailDrafts: false }, daily: { emailDaily: false }, news: { emailNews: false } }[kind];
  await db.user.updateMany({ where: { id: userId }, data: off });
  if (kind === 'daily') await dropDailyCounts(db, userId);
}

/** The numbers its gateways sent are only for the daily email. */
async function dropDailyCounts(db: DbClient, userId: string): Promise<void> {
  await db.savedGateway.updateMany({ where: { userId }, data: { dailyCounts: Prisma.DbNull } });
}

/**
 * Keeps a browser's push address for this account. A browser that was signed in to another account moves here
 * (one person, one browser); past MAX_BROWSERS the oldest is dropped.
 */
export async function savePushSubscription(db: DbClient, userId: string, body: { endpoint: string; keys: { p256dh: string; auth: string } }): Promise<void> {
  await db.pushSubscription.upsert({
    where: { endpoint: body.endpoint },
    create: { userId, endpoint: body.endpoint, p256dh: body.keys.p256dh, auth: body.keys.auth },
    update: { userId, p256dh: body.keys.p256dh, auth: body.keys.auth, createdAt: new Date() },
  });
  const extra = await db.pushSubscription.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, skip: MAX_BROWSERS, select: { id: true } });
  if (extra.length > 0) await db.pushSubscription.deleteMany({ where: { userId, id: { in: extra.map((row) => row.id) } } });
}

/** Only this account's: another account's browser is left alone, and the answer is the same either way. */
export async function removePushSubscription(db: DbClient, userId: string, endpoint: string): Promise<void> {
  await db.pushSubscription.deleteMany({ where: { userId, endpoint } });
}
