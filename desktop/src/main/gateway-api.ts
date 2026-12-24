import type { Connection } from './notice-rules.js';
import type { AccountState, AlertInbox, AppConnection, Attention, ChatApp, JobSite, LinkCode, PairedBrowser, PanelState, WatchedChat, WebsiteCopy } from '../shared/types.js';

type Live = NonNullable<PanelState['live']>;

/** A field of an object from JSON, or undefined. */
function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined;
}
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const textOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const count = (value: unknown): number => (typeof value === 'number' ? value : 0);
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const REASONS = ['linked', 'never', 'expired', 'removed'] as const;
/** An answer that cannot be read counts as not signed in: the gateway itself decides, this only shows it. */
function accountFrom(value: unknown): AccountState {
  return {
    agentAllowed: field(value, 'required') === false || field(value, 'linked') === true,
    reason: REASONS.find((reason) => reason === field(value, 'reason')) ?? 'never',
  };
}

const COPY_STATES = ['off', 'removed', 'starting', 'on'] as const;
function websiteCopyFrom(value: unknown): WebsiteCopy | null {
  const state = COPY_STATES.find((known) => known === field(value, 'state'));
  if (!state || field(value, 'available') !== true) return null;
  return { state, syncedAt: textOrNull(field(value, 'syncedAt')), problem: textOrNull(field(value, 'problem')) };
}

/** Calls this computer's gateway with the owner key. The key stays in the main process. */
export class GatewayApi {
  constructor(
    private readonly baseUrl: () => string,
    private readonly apiKey: () => string,
  ) {}

  private async call(path: string, init: { method?: string; body?: unknown } = {}): Promise<{ status: number; body: unknown }> {
    const response = await fetch(`${this.baseUrl()}${path}`, {
      method: init.method ?? 'GET',
      headers: { Authorization: `Bearer ${this.apiKey()}`, ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      signal: AbortSignal.timeout(10_000),
    });
    const body: unknown = response.status === 204 ? null : await response.json().catch(() => null);
    return { status: response.status, body };
  }

  private async data(path: string): Promise<unknown> {
    const { status, body } = await this.call(path);
    if (status !== 200) throw new Error(`${path} answered ${String(status)}`);
    return field(body, 'data');
  }

  /** Every item of a paged list (`query` without limit or cursor), at most 20 pages of 200 so a bad answer cannot loop. */
  private async allItems(path: string, query: string): Promise<unknown[]> {
    const items: unknown[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 20; page++) {
      const data = await this.data(`${path}?${query}${query ? '&' : ''}limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
      items.push(...list(field(data, 'items')));
      cursor = textOrNull(field(data, 'nextCursor'));
      if (!cursor) break;
    }
    return items;
  }

  /** Everything the window shows about what the gateway reads, in one go. */
  async live(): Promise<Live> {
    const [health, chats, sites, inboxes, browsers, link, account, websiteSync] = await Promise.all([
      this.data('/api/health'),
      this.allItems('/api/chats', 'monitored=true'),
      this.allItems('/api/sources', ''),
      // 503 when this gateway has no inbox support; the panel then shows none.
      this.data('/api/email-accounts').catch(() => null),
      this.data('/api/devices'),
      this.data('/api/session/link-code').catch(() => null),
      this.data('/api/account-link'),
      this.data('/api/website-sync').catch(() => null),
    ]);
    const connection = (app: ChatApp): AppConnection => ({
      status: text(field(health, app)) || 'off',
      pausedAt: textOrNull(field(field(health, 'pausedAt'), app)),
      watching: count(field(field(health, 'watching'), app)),
      linkWaiting: app === 'whatsapp' && typeof field(link, 'svg') === 'string',
    });
    const email = field(health, 'emailAlerts');
    return {
      whatsapp: connection('whatsapp'),
      telegram: connection('telegram'),
      emailAlerts: { enabled: field(email, 'enabled') === true, inboxes: count(field(email, 'inboxes')), failing: count(field(email, 'failing')) },
      account: accountFrom(account),
      websiteCopy: websiteCopyFrom(websiteSync),
      lastMessageReceivedAt: textOrNull(field(health, 'lastMessageReceivedAt')),
      agentListening: count(field(field(health, 'agents'), 'listening')) > 0,
      chats: chats.map(
        (chat): WatchedChat => ({
          id: text(field(chat, 'id')),
          name: text(field(chat, 'name')) || 'Unnamed chat',
          platform: text(field(chat, 'platform')),
          role: textOrNull(field(chat, 'role')),
        }),
      ),
      sites: sites.map(
        (site): JobSite => ({
          id: text(field(site, 'id')),
          name: text(field(site, 'name')),
          url: text(field(site, 'url')),
          enabled: field(site, 'enabled') !== false,
        }),
      ),
      inboxes: list(field(inboxes, 'items')).map(
        (inbox): AlertInbox => ({
          id: text(field(inbox, 'id')),
          label: text(field(inbox, 'address')),
          enabled: field(inbox, 'enabled') === true,
          failing: textOrNull(field(inbox, 'lastError')) !== null,
        }),
      ),
      browsers: list(field(browsers, 'items')).map(
        (browser): PairedBrowser => ({
          id: text(field(browser, 'id')),
          name: text(field(browser, 'name')),
          origin: text(field(browser, 'origin')),
          createdAt: text(field(browser, 'createdAt')),
          lastUsedAt: textOrNull(field(browser, 'lastUsedAt')),
        }),
      ),
    };
  }

  /** What needs the owner, counting new jobs from `since`. Null on a gateway without the route. */
  async attention(since: Date): Promise<Attention | null> {
    const { status, body } = await this.call(`/api/attention?since=${encodeURIComponent(since.toISOString())}`);
    return status === 200 ? (field(body, 'data') as Attention) : null;
  }

  /** Whether each connected app and inbox works right now; one the owner turned off or paused is left out. */
  async connections(): Promise<Connection[]> {
    const [health, inboxes] = await Promise.all([this.data('/api/health'), this.data('/api/email-accounts').catch(() => null)]);
    const apps = (['whatsapp', 'telegram'] as const).flatMap((app): Connection[] => {
      const status = text(field(health, app));
      if (status === '' || status === 'off' || status === 'paused') return [];
      return [{ id: app, name: app === 'whatsapp' ? 'WhatsApp' : 'Telegram', works: status === 'open' }];
    });
    const mail = list(field(inboxes, 'items')).flatMap((inbox): Connection[] =>
      field(inbox, 'enabled') === true ? [{ id: `inbox:${text(field(inbox, 'id'))}`, name: text(field(inbox, 'address')), works: textOrNull(field(inbox, 'lastError')) === null }] : [],
    );
    return [...apps, ...mail];
  }

  async setPaused(app: ChatApp, paused: boolean): Promise<{ ok: boolean; message: string }> {
    const { status, body } = await this.call(`/api/session/${app}/${paused ? 'pause' : 'resume'}`, { method: 'POST' });
    const name = app === 'whatsapp' ? 'WhatsApp' : 'Telegram';
    if (status === 200) return { ok: true, message: paused ? `${name} paused. Nothing new is read until you turn it on.` : `${name} is on again and catching up.` };
    return { ok: false, message: text(field(body, 'message')) || `${name} could not be changed (${String(status)}).` };
  }

  async linkCode(): Promise<LinkCode> {
    const data = await this.data('/api/session/link-code');
    return { status: text(field(data, 'status')), svg: textOrNull(field(data, 'svg')) };
  }

  async removeBrowser(id: string): Promise<{ ok: boolean; message: string }> {
    const { status, body } = await this.call(`/api/devices/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (status === 204) return { ok: true, message: 'Removed. That browser can no longer reach the gateway.' };
    return { ok: false, message: text(field(body, 'message')) || `It could not be removed (${String(status)}).` };
  }
}
