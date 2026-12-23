import type { NoticeKinds } from '../shared/types.js';

/**
 * Which notifications to show, worked out from what the gateway says now and what was already told. No Electron
 * here, so it can be tested on its own (tests/desktop-notices.test.ts).
 */

/** GET /api/attention (src/services/attention.service.ts). */
export interface Attention {
  drafts: { jobId: string; version: number; title: string; company: string | null; onWebsite: boolean }[];
  answers: { id: string; jobId: string; outcome: 'interview' | 'offer'; title: string; company: string | null }[];
  sites: { id: string; name: string }[];
  newJobs: number;
  browserTells: boolean;
}

/** WhatsApp, Telegram or an inbox. */
export interface Connection {
  id: string;
  name: string;
  works: boolean;
}

export interface Notice {
  title: string;
  body: string;
  /** The dashboard page a click opens; null opens the app's own window. */
  opens: string | null;
}

/** Kept in a file, so a restart repeats nothing. */
export interface NoticeMemory {
  /** What was told and is still so. Something that ends is forgotten, so it counts as new if it comes back. */
  told: string[];
  /** Drafts seen at the last look but not told yet: an agent often saves several in a row. */
  held: string[];
  /** Connections that have worked, so only one that stops is news, not one that was never set up. */
  worked: string[];
  /** Since when each connection has been down. */
  downSince: Record<string, string>;
  /** When new jobs were last told about, or when counting began. */
  jobsSince: string | null;
}

export const EMPTY_MEMORY: NoticeMemory = { told: [], held: [], worked: [], downSince: {}, jobsSince: null };
export const DEFAULT_KINDS: NoticeKinds = { drafts: true, answers: true, signIn: true, connections: true, newJobs: false };

/** A dropped connection usually comes back by itself within a minute or two. */
const DOWN_FOR_MS = 5 * 60_000;
const DAY_MS = 86_400_000;
/** New jobs are told about from this hour on, never in the night. */
const MORNING = 9;

const nameOf = ({ title, company }: { title: string; company: string | null }) => (company ? `${title} at ${company}` : title);

/** "WhatsApp", "WhatsApp and Telegram", "WhatsApp, Telegram and 2 more". */
function listed(names: string[]): string {
  if (names.length <= 2) return names.join(' and ');
  return names.length === 3 ? `${names.slice(0, 2).join(', ')} and ${names[2] ?? ''}` : `${names.slice(0, 2).join(', ')} and ${String(names.length - 2)} more`;
}

/** Some of `items` in one notice: the ones not told yet, or none. */
function fresh<T>(items: T[], keyOf: (item: T) => string, told: Set<string>): T[] {
  return items.filter((item) => !told.has(keyOf(item)));
}

export function nextNotices(attention: Attention, connections: Connection[], memory: NoticeMemory, kinds: NoticeKinds, now: Date): { notices: Notice[]; memory: NoticeMemory } {
  const told = new Set(memory.told);
  const notices: Notice[] = [];
  const say = (wanted: boolean, notice: Notice) => {
    if (wanted) notices.push(notice);
  };

  const draftKey = (draft: Attention['drafts'][number]) => `draft:${draft.jobId}:${String(draft.version)}`;
  // The website told them already, on this computer.
  const drafts = attention.drafts.filter((draft) => !(draft.onWebsite && attention.browserTells));
  const waiting = fresh(drafts, draftKey, told);
  const held = waiting.map(draftKey);
  // Told once a look finds nothing newer than the look before, so a run of drafts makes one notice.
  const settled = held.length > 0 && held.every((key) => memory.held.includes(key));
  const [first] = waiting;
  if (settled && first) {
    for (const key of held) told.add(key);
    say(
      kinds.drafts,
      waiting.length === 1
        ? { title: 'A draft is waiting for you', body: `${nameOf(first)}. Nothing is sent until you approve it.`, opens: '/agent#approval' }
        : { title: `${String(waiting.length)} drafts are waiting for you`, body: `${nameOf(first)}, and ${String(waiting.length - 1)} more. Nothing is sent until you approve them.`, opens: '/agent#approval' },
    );
  }

  const answerKey = (answer: Attention['answers'][number]) => `answer:${answer.id}`;
  for (const answer of fresh(attention.answers, answerKey, told)) {
    told.add(answerKey(answer));
    say(kinds.answers, {
      title: answer.outcome === 'offer' ? 'You have a job offer' : 'You have an interview',
      body: `${nameOf(answer)}. Your agent found it in your email.`,
      opens: `/jobs?status=applied&job=${encodeURIComponent(answer.jobId)}`,
    });
  }

  const siteKey = (site: Attention['sites'][number]) => `site:${site.id}`;
  const sites = fresh(attention.sites, siteKey, told);
  if (sites.length > 0) {
    for (const site of sites) told.add(siteKey(site));
    say(kinds.signIn, {
      title: sites.length === 1 ? 'A job website needs you to sign in' : `${String(sites.length)} job websites need you to sign in`,
      body: `Your agent can't look for jobs on ${listed(sites.map((site) => site.name))} until you do.`,
      opens: '/sources?tab=sites',
    });
  }

  const worked = new Set(memory.worked);
  const downSince: Record<string, string> = {};
  const down: Connection[] = [];
  for (const connection of connections) {
    const key = `down:${connection.id}`;
    if (connection.works) {
      worked.add(connection.id);
      told.delete(key);
      continue;
    }
    if (!worked.has(connection.id)) continue;
    const since = memory.downSince[connection.id] ?? now.toISOString();
    downSince[connection.id] = since;
    if (!told.has(key) && now.getTime() - Date.parse(since) >= DOWN_FOR_MS) {
      told.add(key);
      down.push(connection);
    }
  }
  const [lost] = down;
  if (lost) {
    say(
      kinds.connections,
      down.length > 1
        ? { title: `${listed(down.map((item) => item.name))} stopped working`, body: "Check this computer's internet connection, then open Job Gateway.", opens: null }
        : lost.id.startsWith('inbox:')
          ? { title: 'An email inbox stopped working', body: `Job Gateway can't read ${lost.name}. Open the Sources page to fix it.`, opens: '/sources?tab=inboxes' }
          : { title: `${lost.name} is disconnected`, body: 'New job posts in your chats are not being read. Open Job Gateway to connect it again.', opens: null },
    );
  }

  let jobsSince = memory.jobsSince ?? now.toISOString();
  if (now.getTime() - Date.parse(jobsSince) >= DAY_MS / 2 && now.getHours() >= MORNING && new Date(jobsSince).toDateString() !== now.toDateString()) {
    jobsSince = now.toISOString();
    say(kinds.newJobs && attention.newJobs > 0, {
      title: attention.newJobs === 1 ? '1 new job' : `${String(attention.newJobs)} new jobs`,
      body: 'Found since yesterday. Open the Jobs page to see them.',
      opens: '/jobs',
    });
  }

  // Forget what is over: approved drafts, sites signed in to, inboxes removed.
  const still = new Set([
    ...attention.drafts.map(draftKey),
    ...attention.answers.map(answerKey),
    ...attention.sites.map(siteKey),
    ...connections.map((connection) => `down:${connection.id}`),
  ]);
  return {
    notices,
    memory: { told: [...told].filter((key) => still.has(key)), held, worked: [...worked].filter((id) => connections.some((item) => item.id === id) || !id.startsWith('inbox:')), downSince, jobsSince },
  };
}
