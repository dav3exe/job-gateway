import { describe, expect, it } from 'vitest';

interface Notice { title: string; body: string; opens: string | null }
interface Memory { told: string[]; held: string[]; worked: string[]; downSince: Record<string, string>; jobsSince: string | null }
interface Kinds { drafts: boolean; answers: boolean; signIn: boolean; connections: boolean; newJobs: boolean }
interface Attention {
  drafts: { jobId: string; version: number; title: string; company: string | null; onWebsite: boolean }[];
  answers: { id: string; jobId: string; outcome: 'interview' | 'offer'; title: string; company: string | null }[];
  sites: { id: string; name: string }[];
  newJobs: number;
  browserTells: boolean;
}
// The desktop app's own file (CommonJS, its own tsconfig), loaded at run time like import-gateway.test.ts.
const desktopModule = '../desktop/src/main/notice-rules.ts';
const { nextNotices, EMPTY_MEMORY, DEFAULT_KINDS } = (await import(desktopModule)) as {
  nextNotices: (attention: Attention, connections: { id: string; name: string; works: boolean }[], memory: Memory, kinds: Kinds, now: Date) => { notices: Notice[]; memory: Memory };
  EMPTY_MEMORY: Memory;
  DEFAULT_KINDS: Kinds;
};

const nothing: Attention = { drafts: [], answers: [], sites: [], newJobs: 0, browserTells: false };
const draft = (jobId: string, more: Partial<Attention['drafts'][number]> = {}) => ({ jobId, version: 1, title: 'Registered nurse', company: 'Lakeside Clinic', onWebsite: false, ...more });
const start = new Date(2026, 11, 23, 8, 0);

/** Looks once a minute at what each step says, from a fresh install, and gives back what was shown at each. */
function looks(steps: { attention?: Partial<Attention>; connections?: { id: string; name: string; works: boolean }[]; minutes?: number }[], kinds: Partial<Kinds> = {}): Notice[][] {
  let memory = EMPTY_MEMORY;
  let at = start.getTime();
  return steps.map(({ attention, connections = [], minutes = 1 }) => {
    at += minutes * 60_000;
    const next = nextNotices({ ...nothing, ...attention }, connections, memory, { ...DEFAULT_KINDS, ...kinds }, new Date(at));
    memory = next.memory;
    return next.notices;
  });
}
const titles = (shown: Notice[][]) => shown.map((notices) => notices.map((notice) => notice.title));

describe('desktop notifications', () => {
  it('a run of drafts makes one notice, once it has been quiet, and is not repeated', () => {
    const shown = looks([{ attention: { drafts: [draft('a')] } }, { attention: { drafts: [draft('b'), draft('a')] } }, { attention: { drafts: [draft('b'), draft('a')] } }, { attention: { drafts: [draft('b'), draft('a')] } }]);
    expect(titles(shown)).toEqual([[], [], ['2 drafts are waiting for you'], []]);
    expect(shown[2]?.[0]).toMatchObject({ body: 'Registered nurse at Lakeside Clinic, and 1 more. Nothing is sent until you approve them.', opens: '/agent#approval' });
  });

  it('a rewritten draft is new again', () => {
    const again = { attention: { drafts: [draft('a', { version: 2 })] } };
    expect(titles(looks([{ attention: { drafts: [draft('a')] } }, { attention: { drafts: [draft('a')] } }, again, again]))).toEqual([[], ['A draft is waiting for you'], [], ['A draft is waiting for you']]);
  });

  it('leaves a website draft to the browser that already tells the owner, and only that', () => {
    const attention = { browserTells: true, drafts: [draft('site', { onWebsite: true }), draft('chat', { title: 'Truck driver', company: null })] };
    expect(looks([{ attention }, { attention }])[1]).toEqual([{ title: 'A draft is waiting for you', body: 'Truck driver. Nothing is sent until you approve it.', opens: '/agent#approval' }]);
  });

  it('tells good news once and opens that job', () => {
    const attention = { answers: [{ id: '7', jobId: 'j 1', outcome: 'offer' as const, title: 'Bookkeeper', company: 'Harbour & Finch' }] };
    const [first, second] = looks([{ attention }, { attention }]);
    expect(first).toEqual([{ title: 'You have a job offer', body: 'Bookkeeper at Harbour & Finch. Your agent found it in your email.', opens: '/jobs?status=applied&job=j%201' }]);
    expect(second).toEqual([]);
  });

  it('asks for a sign-in again only after the last one worked', () => {
    const needs = { attention: { sites: [{ id: 's', name: 'Care Jobs' }] } };
    expect(titles(looks([needs, needs, {}, needs]))).toEqual([['A job website needs you to sign in'], [], [], ['A job website needs you to sign in']]);
  });

  it('a short drop is not news, a lasting one is, and an app that was never connected is not', () => {
    const app = (works: boolean) => [{ id: 'whatsapp', name: 'WhatsApp', works }, { id: 'telegram', name: 'Telegram', works: false }];
    const shown = looks([{ connections: app(true) }, { connections: app(false) }, { connections: app(true) }, { connections: app(false) }, { connections: app(false), minutes: 4 }, { connections: app(false) }, { connections: app(false), minutes: 60 }]);
    expect(titles(shown)).toEqual([[], [], [], [], [], ['WhatsApp is disconnected'], []]);
  });

  it('everything dropping at once is one notice', () => {
    const all = (works: boolean) => [{ id: 'whatsapp', name: 'WhatsApp', works }, { id: 'telegram', name: 'Telegram', works }, { id: 'inbox:1', name: 'me@example.com', works }];
    expect(titles(looks([{ connections: all(true) }, { connections: all(false) }, { connections: all(false), minutes: 5 }]))[2]).toEqual(['WhatsApp, Telegram and me@example.com stopped working']);
  });

  it('new jobs are off at first, then at most once a day and never at night', () => {
    const jobs = { attention: { newJobs: 12 } };
    const day = [jobs, { ...jobs, minutes: 60 * 3 }, { ...jobs, minutes: 60 * 17 }, { ...jobs, minutes: 60 * 6 }, { ...jobs, minutes: 60 }];
    expect(titles(looks(day)).flat()).toEqual([]);
    // From 08:01: 11:01 the same day, 04:01 at night, 10:01 the next morning, 11:01.
    expect(titles(looks(day, { newJobs: true }))).toEqual([[], [], [], ['12 new jobs'], []]);
  });

  it('what happened while a kind was off is not brought up when it goes on', () => {
    const site = { sites: [{ id: 's', name: 'Care Jobs' }] };
    const off = nextNotices({ ...nothing, ...site }, [], EMPTY_MEMORY, { ...DEFAULT_KINDS, signIn: false }, start);
    expect(off.notices).toEqual([]);
    expect(nextNotices({ ...nothing, ...site }, [], off.memory, DEFAULT_KINDS, start).notices).toEqual([]);
  });
});
