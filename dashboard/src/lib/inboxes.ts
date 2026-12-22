import type { EmailInbox, ExpectedReply } from '@/schemas/gateway.schema';
import { shortDay } from './job-history';

/** Whether the gateway does anything with this inbox. */
export const inboxIsOn = (inbox: EmailInbox): boolean => inbox.enabled || inbox.checkReplies === true;

/** Why the inbox is not working, or null when all is well. Only what is switched on counts. */
export const inboxProblem = (inbox: EmailInbox): string | null => (inbox.enabled ? inbox.lastError : null) ?? (inbox.checkReplies ? inbox.repliesError : null);

/** The last time something the inbox is used for worked. */
export function inboxCheckedAt(inbox: EmailInbox): string | null {
  const times = [inbox.enabled ? inbox.lastCheckedAt : null, inbox.checkReplies ? inbox.repliesCheckedAt : null].filter((time): time is string => time !== null);
  return times.sort().at(-1) ?? null;
}

/** What the gateway does with an inbox, in words, for screens too narrow for the two columns. */
export function inboxUse(inbox: EmailInbox): string {
  if (inbox.enabled) return inbox.checkReplies ? 'Finds new jobs and checks for replies' : 'Finds new jobs';
  return inbox.checkReplies ? 'Checks for replies to applications' : 'Not checking this inbox';
}

export interface WaitingCompany {
  name: string;
  /** "Applied 20 Dec", for the latest application. */
  when: string;
  /** Which inbox a reply is looked for in, one line for each different answer. */
  where: string;
}

function whereWeLook({ appliedWith, search }: ExpectedReply): string {
  if (!appliedWith) return "We don't know which email address you applied with, so we look in every inbox that checks for replies.";
  if (search === 'not_checked') return `You applied with ${appliedWith}. That inbox doesn't check for replies yet, so we can't look there.`;
  if (search === 'not_added') return `You applied with ${appliedWith}. That inbox hasn't been added to Job Gateway, so we can't look there.`;
  return `You applied with ${appliedWith}`;
}

/** The companies the owner is waiting to hear from, latest application first; several applications to one are one row. */
export function waitingCompanies(items: readonly ExpectedReply[], now = new Date()): { companies: WaitingCompany[]; unnamed: number } {
  const byName = new Map<string, ExpectedReply[]>();
  let unnamed = 0;
  for (const item of [...items].sort((a, b) => b.appliedAt.localeCompare(a.appliedAt))) {
    if (!item.company) {
      unnamed += 1;
      continue;
    }
    const key = item.company.trim().toLowerCase();
    byName.set(key, [...(byName.get(key) ?? []), item]);
  }
  const companies = [...byName.values()].flatMap((group) => {
    const [latest] = group;
    if (!latest?.company) return [];
    return [{ name: latest.company, when: `Applied ${shortDay(latest.appliedAt, now)}`, where: [...new Set(group.map(whereWeLook))].join('\n') }];
  });
  return { companies, unnamed };
}
