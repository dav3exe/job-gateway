import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Notification } from 'electron';
import type { NoticeKinds, NotificationChange, NotificationsState } from '../shared/types.js';
import type { GatewayApi } from './gateway-api.js';
import { DEFAULT_KINDS, EMPTY_MEMORY, nextNotices, type Notice, type NoticeMemory } from './notice-rules.js';

const FILE = 'notifications.json';
const EVERY_MS = 60_000;
const KINDS = Object.keys(DEFAULT_KINDS) as (keyof NoticeKinds)[];

interface Saved {
  on: boolean;
  kinds: NoticeKinds;
  memory: NoticeMemory;
}

interface NotifierDeps {
  dir: string;
  api: Pick<GatewayApi, 'attention' | 'connections'>;
  running: () => boolean;
  /** Opens a dashboard page, or the app's own window for null. */
  open: (path: string | null) => void;
}

/** Looks once a minute for something that needs the owner, and shows it as a system notification. */
export class Notifier {
  private saved: Saved;
  private timer: NodeJS.Timeout | null = null;
  private looking = false;
  /** Kept until closed: a notification the garbage collector takes loses its click. */
  private readonly shown = new Set<Notification>();

  constructor(private readonly deps: NotifierDeps) {
    this.saved = this.read();
  }

  get state(): NotificationsState {
    return { supported: Notification.isSupported(), on: this.saved.on, kinds: this.saved.kinds };
  }

  start(): void {
    this.timer ??= setInterval(() => void this.look(), EVERY_MS);
    this.timer.unref();
  }

  /** From the window, so nothing about it is trusted. */
  set(change: unknown): void {
    const { on, kinds } = (typeof change === 'object' && change !== null ? change : {}) as NotificationChange;
    const next = { ...this.saved.kinds };
    for (const kind of KINDS) if (typeof kinds?.[kind] === 'boolean') next[kind] = kinds[kind];
    this.save({ ...this.saved, on: typeof on === 'boolean' ? on : this.saved.on, kinds: next });
  }

  test(): void {
    this.show({ title: 'Notifications are working', body: 'Job Gateway will tell you here when something needs you.', opens: null });
  }

  /** The gateway stopped and could not start again by itself. Shown only while notifications are on. */
  gatewayStopped(): void {
    if (!this.saved.on) return;
    this.show({ title: 'Job Gateway stopped', body: "It stopped and couldn't start again on its own. Open Job Gateway to see why and turn it back on.", opens: null });
  }

  /** After "Delete all data": back to how a new install starts. */
  forget(): void {
    rmSync(join(this.deps.dir, FILE), { force: true });
    this.saved = this.read();
  }

  private async look(): Promise<void> {
    if (this.looking || !this.deps.running() || !Notification.isSupported()) return;
    this.looking = true;
    try {
      const { memory } = this.saved;
      const since = memory.jobsSince ? new Date(memory.jobsSince) : new Date();
      const [attention, connections] = await Promise.all([this.deps.api.attention(since), this.deps.api.connections()]);
      if (!attention) return;
      // Off keeps looking without saying anything, so turning it on does not bring up old news.
      const kinds = this.saved.on ? this.saved.kinds : { drafts: false, answers: false, signIn: false, connections: false, newJobs: false };
      const next = nextNotices(attention, connections, memory, kinds, new Date());
      this.save({ ...this.saved, memory: next.memory });
      for (const notice of next.notices) this.show(notice);
    } catch {
      // The gateway did not answer: it is starting, stopping or busy. The next look tries again.
    } finally {
      this.looking = false;
    }
  }

  private show({ title, body, opens }: Notice): void {
    if (!Notification.isSupported()) return;
    const notification = new Notification({ title, body });
    this.shown.add(notification);
    notification.on('click', () => {
      this.shown.delete(notification);
      this.deps.open(opens);
    });
    notification.on('close', () => {
      this.shown.delete(notification);
    });
    notification.show();
  }

  private read(): Saved {
    const start: Saved = { on: true, kinds: DEFAULT_KINDS, memory: EMPTY_MEMORY };
    try {
      const raw = JSON.parse(readFileSync(join(this.deps.dir, FILE), 'utf8')) as Partial<Saved>;
      return { on: raw.on ?? true, kinds: { ...DEFAULT_KINDS, ...raw.kinds }, memory: { ...EMPTY_MEMORY, ...raw.memory } };
    } catch {
      // No file yet, or one that cannot be read: start as new.
      return start;
    }
  }

  private save(next: Saved): void {
    this.saved = next;
    try {
      writeFileSync(join(this.deps.dir, FILE), JSON.stringify(next), 'utf8');
    } catch {
      // A full disk must not stop the app; the worst is a repeated notification after a restart.
    }
  }
}
