'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { deleteSession, requireSession } from '@/lib/session';
import { NEEDS_YOU_COOKIE, needsYouKeySchema, parseDismissed, serializeDismissed } from '@/lib/needs-you';
import { SETUP_HIDDEN_COOKIE } from '@/lib/setup-hidden';

/** Hides or shows the "Set up your gateway" checklist (and the Gateway tab's count) in this browser. */
export async function setSetupHidden(hidden: boolean): Promise<void> {
  await requireSession();
  const store = await cookies();
  if (z.boolean().parse(hidden)) {
    store.set(SETUP_HIDDEN_COOKIE, '1', { httpOnly: true, sameSite: 'lax', secure: false, path: '/', maxAge: 365 * 24 * 60 * 60 });
  } else {
    store.delete(SETUP_HIDDEN_COOKIE);
  }
  revalidatePath('/', 'layout');
}

/** Hides one "Needs you" item in this browser; a new item shows the bar again. */
export async function dismissNeedsYou(key: string): Promise<void> {
  await requireSession();
  const parsed = needsYouKeySchema.safeParse(key);
  if (!parsed.success) return;
  const store = await cookies();
  const keys = parseDismissed(store.get(NEEDS_YOU_COOKIE)?.value).filter((existing) => existing !== parsed.data);
  store.set(NEEDS_YOU_COOKIE, serializeDismissed([...keys, parsed.data]), { httpOnly: true, sameSite: 'lax', secure: false, path: '/', maxAge: 365 * 24 * 60 * 60 });
  revalidatePath('/', 'layout');
}

export async function signOut(): Promise<void> {
  await deleteSession();
  redirect('/login');
}
