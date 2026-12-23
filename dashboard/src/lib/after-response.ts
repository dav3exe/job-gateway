import 'server-only';
import { after } from 'next/server';
import { db } from './db';
import { databaseUrl } from './env';
import { canNotify, draftNoticeTiming, noticeWaitingDrafts, sendWelcome } from '@/services/notifications.service';

/**
 * Tells the owner about drafts that started waiting, once the response has gone, so an agent's call is never slowed
 * by an email. `settle`: wait for the agent to finish saving (an agent's drafts come one call at a time); a gateway's
 * batch arrives whole, and its clock may differ from ours, so it does not wait. Does nothing (and reads nothing) until
 * email or push keys are set.
 */
export function noticeDraftsLater(userId: string, { settle }: { settle: boolean }): void {
  if (!canNotify()) return;
  const savedAt = new Date();
  after(async () => {
    try {
      if (settle) await new Promise((resolve) => setTimeout(resolve, draftNoticeTiming.settleMs));
      await noticeWaitingDrafts(db(databaseUrl()), userId, settle ? { savedAt } : {});
    } catch (error) {
      console.error('Telling the owner about drafts failed:', error instanceof Error ? error.message : 'an unknown error');
    }
  });
}

/** Emails a new account its welcome once they are signed in, so signing up never waits for an email or fails with it. */
export function welcomeLater(user: { id: string; email: string }): void {
  if (!canNotify()) return;
  after(async () => {
    try {
      await sendWelcome(db(databaseUrl()), user);
    } catch (error) {
      console.error('The welcome email failed:', error instanceof Error ? error.message : 'an unknown error');
    }
  });
}
