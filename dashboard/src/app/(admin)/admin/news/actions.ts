'use server';

import { revalidatePath } from 'next/cache';
import { describeError } from '@/lib/api-response';
import { db } from '@/lib/db';
import { databaseUrl } from '@/lib/env';
import { requireAdmin } from '@/lib/session';
import { announcementFormSchema, type AnnouncementForm } from '@/schemas/announcement.schema';
import { announcementFromForm, createAnnouncement, sendAnnouncementTest } from '@/services/announcements.service';

export type NewsActionResult = { ok: true; message: string } | { ok: false; message: string };

/** The news and updates email to the admin alone, so they read it in their own mail app first. */
export async function sendNewsTestAction(input: AnnouncementForm): Promise<NewsActionResult> {
  const admin = await requireAdmin();
  try {
    const sent = await sendAnnouncementTest(db(databaseUrl()), admin.userId, announcementFromForm(announcementFormSchema.parse(input)));
    if (sent === null) return { ok: false, message: 'You sent a test less than a minute ago. Try again in a minute.' };
    return sent ? { ok: true, message: `Sent to ${admin.email}.` } : { ok: false, message: 'The email did not go. Check that Brevo is set up on the site.' };
  } catch (error) {
    return { ok: false, message: describeError(error, 'Sending a test').message };
  }
}

/** Keeps it for the daily run, which sends it to everyone with news emails on, a few hundred a day. */
export async function sendNewsAction(input: AnnouncementForm): Promise<NewsActionResult> {
  const admin = await requireAdmin();
  try {
    await createAnnouncement(db(databaseUrl()), announcementFromForm(announcementFormSchema.parse(input)), admin.userId);
    revalidatePath('/admin');
    return { ok: true, message: 'It goes out with the next daily run, at 6pm Lagos time.' };
  } catch (error) {
    return { ok: false, message: describeError(error, 'Sending the news email').message };
  }
}
