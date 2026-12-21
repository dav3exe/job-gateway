'use server';

import { revalidatePath } from 'next/cache';
import { describeError } from '@/lib/api-response';
import { db } from '@/lib/db';
import { databaseUrl } from '@/lib/env';
import { requireAdmin } from '@/lib/session';
import { noticeFormSchema, noticeIdSchema, type NoticeForm } from '@/schemas/notice.schema';
import { postNotice, withdrawNotice } from '@/services/notice.service';

export type NoticeActionResult = { ok: true } | { ok: false; message: string };

/** Each is a public endpoint of its own: the admin check comes first, outside the try, as in the skill actions. */
async function asAdmin(action: string, run: (adminId: string) => Promise<unknown>): Promise<NoticeActionResult> {
  const { userId } = await requireAdmin();
  try {
    await run(userId);
    revalidatePath('/admin');
    return { ok: true };
  } catch (error) {
    return { ok: false, message: describeError(error, action).message };
  }
}

export async function postNoticeAction(input: NoticeForm): Promise<NoticeActionResult> {
  return asAdmin('Sending a notice', (adminId) => postNotice(db(databaseUrl()), adminId, noticeFormSchema.parse(input)));
}

export async function withdrawNoticeAction(id: string): Promise<NoticeActionResult> {
  return asAdmin('Withdrawing a notice', () => withdrawNotice(db(databaseUrl()), noticeIdSchema.parse(id)));
}
