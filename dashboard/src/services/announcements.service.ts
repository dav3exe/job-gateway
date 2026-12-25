import 'server-only';
import { CONTACT_EMAIL, CONTACT_X, CONTACT_X_URL } from '@/lib/contact';
import type { DbClient } from '@/lib/db';
import type { EmailBlock } from '@/lib/email-template';
import { emailConfig, siteUrl } from '@/lib/notify-config';
import { toLines, type AnnouncementForm } from '@/schemas/announcement.schema';
import { tell, type Notice } from '@/services/notifications.service';

/** What an announcement says, as stored. */
export interface AnnouncementText {
  headline: string;
  intro: string;
  added: string[];
  fixed: string[];
  desktopVersion: string | null;
  notesUrl: string | null;
}

export interface AnnouncementProgress {
  id: string;
  headline: string;
  createdAt: Date;
  /** Accounts it went to (or skipped because their emails were off when its turn came). */
  sent: number;
  /** Accounts still to get it. */
  waiting: number;
}

export function announcementFromForm(form: AnnouncementForm): AnnouncementText {
  return {
    headline: form.headline,
    intro: form.intro,
    added: toLines(form.added),
    fixed: toLines(form.fixed),
    desktopVersion: form.desktopVersion || null,
    notesUrl: form.notesUrl || null,
  };
}

const stringList = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []);

/** How to reach the owner, at the end of every news email. */
const HELP: EmailBlock = {
  kind: 'part',
  title: 'Need help?',
  text: "Tell me what you were doing and what happened. Please don't send keys, codes or passwords.",
  links: [
    { label: `Email ${CONTACT_EMAIL}`, url: `mailto:${CONTACT_EMAIL}?subject=Job%20Gateway%20help` },
    { label: `Message ${CONTACT_X} on X`, url: CONTACT_X_URL },
  ],
};

/** The email. The desktop part goes only to people with a gateway, who are the ones with the desktop app. */
export function announcementNotice(text: AnnouncementText, { hasGateway }: { hasGateway: boolean }): Notice {
  const desktop = text.desktopVersion && hasGateway ? text.desktopVersion : null;
  return {
    subject: text.headline,
    pushText: text.intro,
    path: '/',
    kind: 'news',
    email: {
      preheader: desktop ? `Desktop app ${desktop} is ready. Here is what changed.` : text.intro,
      headline: text.headline,
      blocks: [
        { kind: 'text', text: text.intro },
        ...(desktop
          ? [
              {
                kind: 'part' as const,
                title: `Desktop app ${desktop} is ready`,
                text: 'Open Job Gateway on your computer. Under On this computer, find Updates and press Check now. On Windows, press Restart to update once it has downloaded. On a Mac, press Download update and follow the steps it shows. If that does not work, get the app from our website.',
                // The page anyone can open: the Gateway page needs a sign-in and a connected browser, which an owner who has not updated may not have.
                button: { label: 'Get the app', url: `${siteUrl()}/versions` },
              },
            ]
          : []),
        ...(text.added.length > 0 ? [{ kind: 'part' as const, title: 'New', items: text.added }] : []),
        ...(text.fixed.length > 0 ? [{ kind: 'part' as const, title: 'Fixed', items: text.fixed }] : []),
        ...(text.notesUrl ? [{ kind: 'part' as const, title: 'More about this release', links: [{ label: 'Read everything that changed', url: text.notesUrl }] }] : []),
        ...(desktop ? [] : [{ kind: 'buttons' as const, buttons: [{ label: 'Open Job Gateway', url: siteUrl() }] }]),
        HELP,
      ],
      why: 'You get this because news emails are on.',
    },
  };
}

/** Kept for the daily run to send. Nothing goes out now. */
export async function createAnnouncement(db: DbClient, text: AnnouncementText, adminId: string): Promise<string> {
  const row = await db.announcement.create({ data: { ...text, createdBy: adminId }, select: { id: true } });
  return row.id;
}

/** Who still waits for an announcement: accounts that existed when it was written and have news emails on. */
const waitingFor = (announcement: { id: string; createdAt: Date }) => ({
  emailNews: true,
  createdAt: { lte: announcement.createdAt },
  OR: [{ newsSentId: null }, { newsSentId: { not: announcement.id } }],
});

/** The newest announcement and how far it has gone, for the Admin page. */
export async function latestAnnouncement(db: DbClient): Promise<AnnouncementProgress | null> {
  const latest = await db.announcement.findFirst({ orderBy: { createdAt: 'desc' }, select: { id: true, headline: true, createdAt: true } });
  if (!latest) return null;
  const [sent, waiting] = await Promise.all([db.user.count({ where: { newsSentId: latest.id } }), db.user.count({ where: waitingFor(latest) })]);
  return { ...latest, sent, waiting };
}

/**
 * Sends the newest announcement to at most `budget` more accounts, from the daily run. Each account is claimed
 * before its email goes, so two runs at once never send it twice; a failed email gives the claim back for the next
 * run, and Brevo's sending limit (429) or `deadline` (a Date.now() time) ends the run. Email only: news is no reason
 * to buzz a phone.
 */
export async function sendAnnouncements(db: DbClient, budget: number, deadline = Number.POSITIVE_INFINITY): Promise<number> {
  if (budget <= 0 || !emailConfig()) return 0;
  const latest = await db.announcement.findFirst({ orderBy: { createdAt: 'desc' } });
  if (!latest) return 0;
  const text: AnnouncementText = { ...latest, added: stringList(latest.added), fixed: stringList(latest.fixed) };
  const users = await db.user.findMany({
    where: waitingFor(latest),
    orderBy: { id: 'asc' },
    select: { id: true, email: true, newsSentId: true, _count: { select: { gateways: true } } },
    take: budget,
  });
  let sent = 0;
  for (const user of users) {
    if (Date.now() >= deadline) break;
    const claimed = await db.user.updateMany({ where: { id: user.id, newsSentId: user.newsSentId, emailNews: true }, data: { newsSentId: latest.id } });
    if (claimed.count === 0) continue;
    const { emailed, email } = await tell(db, user, announcementNotice(text, { hasGateway: user._count.gateways > 0 }), true, { push: false });
    if (emailed) {
      sent += 1;
      continue;
    }
    await db.user.updateMany({ where: { id: user.id, newsSentId: latest.id }, data: { newsSentId: user.newsSentId } });
    if (email === 'limited') break;
  }
  return sent;
}

/** "Send me a test" on the Admin page: the email as an owner with a gateway would get it, to the admin alone. */
export async function sendAnnouncementTest(db: DbClient, adminId: string, text: AnnouncementText, now = new Date()): Promise<boolean | null> {
  const claimed = await db.user.updateMany({
    where: { id: adminId, OR: [{ testNoticeAt: null }, { testNoticeAt: { lt: new Date(now.getTime() - 60_000) } }] },
    data: { testNoticeAt: now },
  });
  if (claimed.count === 0) return null;
  const admin = await db.user.findUniqueOrThrow({ where: { id: adminId }, select: { id: true, email: true } });
  const { emailed } = await tell(db, admin, announcementNotice(text, { hasGateway: true }), true, { push: false });
  return emailed;
}
