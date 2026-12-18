import 'server-only';
import { after } from 'next/server';
import { db } from './db';
import { databaseUrl } from './env';
import { canNotify, noticeWaitingDrafts } from '@/services/notifications.service';

/**
 * Tells the owner about drafts that started waiting, once the response has gone, so an agent's call is never slowed
 * by an email. Does nothing (and reads nothing) until email or push keys are set.
 */
export function noticeDraftsLater(userId: string): void {
  if (!canNotify()) return;
  after(async () => {
    try {
      await noticeWaitingDrafts(db(databaseUrl()), userId);
    } catch (error) {
      console.error('Telling the owner about drafts failed:', error instanceof Error ? error.message : 'an unknown error');
    }
  });
}
