import type { ChatApp, LinkCode, PanelApi, PanelState } from '../shared/types.js';
import { LINE_ICONS, MARKS, type LineIcon } from './icons.mjs';

declare global {
  interface Window {
    panel: PanelApi;
  }
}

const panel = window.panel;
const page = document.getElementById('page');
const runStatus = document.getElementById('run-status');

/** What only the window knows: results of the last actions, and what is busy or open. */
const ui = {
  results: new Map<string, { text: string; error: boolean }>(),
  busy: new Set<string>(),
  linkCode: null as LinkCode | null,
  linking: false,
};
let last: PanelState | null = null;

type Child = Node | string | null | false | undefined;

/** Builds an element. Text always goes in as text, never as markup. */
function h(tag: string, attrs: Record<string, string | boolean | undefined> = {}, ...children: Child[]): HTMLElement {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === undefined || value === false) continue;
    element.setAttribute(name, value === true ? '' : value);
  }
  for (const child of children) if (child !== null && child !== false && child !== undefined) element.append(child);
  return element;
}

const SVG = 'http://www.w3.org/2000/svg';

/** A lucide line icon, from the fixed set in icons.mts (trusted markup, never data). */
function icon(name: LineIcon): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = LINE_ICONS[name];
  return svg;
}

function mark(app: ChatApp): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'mark');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', MARKS[app]);
  svg.append(path);
  return svg;
}

function module(title: string, options: { id?: string; aside?: Child; className?: string }, ...children: Child[]): HTMLElement {
  return h(
    'section',
    { class: `module ${options.className ?? ''}`.trim(), id: options.id, 'aria-label': title },
    h('h2', { class: 'module-head' }, title, options.aside ? h('span', { class: 'head-aside' }, options.aside) : null),
    ...children,
  );
}

function button(label: string, key: string, onClick: () => Promise<void>, options: { primary?: boolean; small?: boolean; icon?: LineIcon } = {}): HTMLElement {
  const classes = ['button', options.primary ? 'primary' : '', options.small ? 'sm' : ''].filter(Boolean).join(' ');
  const element = h('button', { class: classes, type: 'button', 'data-key': key, disabled: ui.busy.has(key) }, options.icon ? icon(options.icon) : null, label);
  element.addEventListener('click', () => {
    void act(key, onClick);
  });
  return element;
}

function switchControl(label: string, key: string, checked: boolean, onChange: (next: boolean) => Promise<void>): HTMLElement {
  const element = h(
    'button',
    { class: 'switch', type: 'button', role: 'switch', 'aria-checked': String(checked), 'aria-label': label, 'data-key': key, disabled: ui.busy.has(key) },
    h('span', { class: 'switch-knob' }),
  );
  element.addEventListener('click', () => {
    void act(key, () => onChange(!checked));
  });
  return element;
}

function resultLine(key: string): HTMLElement | null {
  const result = ui.results.get(key);
  return result ? h('p', { class: `result-line${result.error ? ' is-error' : ''}`, role: 'status' }, result.text) : null;
}

/** Runs an action with its control marked busy, then redraws from fresh state. */
async function act(key: string, work: () => Promise<void>): Promise<void> {
  if (ui.busy.has(key)) return;
  ui.busy.add(key);
  draw();
  try {
    await work();
  } catch (error) {
    ui.results.set(key, { text: error instanceof Error ? error.message : 'That did not work.', error: true });
  } finally {
    ui.busy.delete(key);
    await refresh();
  }
}

const time = (iso: string | null): string =>
  iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';

function ago(iso: string | null): string {
  if (!iso) return 'never';
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${String(minutes)} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${String(hours)} h ago`;
  return new Date(iso).toLocaleDateString();
}

const RUN_WORDS: Record<PanelState['run'], string> = {
  starting: 'Starting',
  running: 'Running',
  stopped: 'Stopped',
  failed: 'Stopped, needs you',
};

function statusModule(state: PanelState): HTMLElement {
  const running = state.run === 'running' || state.run === 'starting';
  const badge =
    state.run === 'running'
      ? h('span', { class: 'badge badge-on' }, 'On')
      : state.run === 'failed'
        ? h('span', { class: 'badge badge-alarm' }, 'Needs you')
        : h('span', { class: 'badge badge-off' }, state.run === 'starting' ? 'Starting' : 'Off');
  return module(
    'Gateway',
    { id: 'status', aside: badge },
    h(
      'div',
      { class: 'module-body' },
      h(
        'div',
        { class: 'state-line' },
        h('p', { class: 'state-word' }, RUN_WORDS[state.run]),
        state.run === 'running' && state.startedAt ? h('span', { class: 'muted num' }, `since ${time(state.startedAt)}`) : null,
      ),
      state.runNote ? h('p', { class: 'alarm-text' }, state.runNote) : null,
      h(
        'p',
        { class: 'muted' },
        running
          ? 'While it runs it reads the chats, websites and inboxes listed on this page, and nothing else. Stopping it stops all reading at once.'
          : 'Nothing is being read. Your saved jobs and settings stay on this computer.',
      ),
      h(
        'dl',
        { class: 'facts' },
        h('dt', {}, 'Address'),
        h('dd', { class: 'num' }, `127.0.0.1:${String(state.port)} (this computer only)`),
        h('dt', {}, 'Data folder'),
        h('dd', {}, state.dataDir),
        h('dt', {}, 'Last message'),
        h('dd', { class: 'num' }, state.live ? ago(state.live.lastMessageReceivedAt) : '–'),
      ),
      h(
        'div',
        { class: 'actions' },
        running
          ? button('Stop the gateway', 'stop', () => panel.stop(), { icon: 'power' })
          : button('Start the gateway', 'start', () => panel.start(), { primary: true, icon: 'power' }),
        button('Open data folder', 'open-data', () => panel.openDataFolder(), { icon: 'folder' }),
        button('Quit', 'quit', () => panel.quit()),
      ),
    ),
  );
}

function appRow(app: ChatApp, state: PanelState): HTMLElement {
  const name = app === 'whatsapp' ? 'WhatsApp' : 'Telegram';
  const connection = state.live?.[app];
  const status = connection?.status ?? 'off';
  const key = `pause-${app}`;
  let note: string;
  let control: HTMLElement | null = null;
  if (!connection) note = 'Not reading while the gateway is stopped';
  else if (status === 'paused') {
    note = `Paused ${ago(connection.pausedAt)} · not reading new messages`;
    control = switchControl(`Read ${name}`, key, false, async (next) => {
      const result = await panel.setPaused(app, !next);
      ui.results.set(key, { text: result.message, error: !result.ok });
    });
  } else if (status === 'open') {
    note = `On · watching ${String(connection.watching)} chat${connection.watching === 1 ? '' : 's'}`;
    control = switchControl(`Read ${name}`, key, true, async (next) => {
      const result = await panel.setPaused(app, !next);
      ui.results.set(key, { text: result.message, error: !result.ok });
    });
  } else if (status === 'off') note = app === 'telegram' ? 'Not connected' : 'Turned off';
  else if (app === 'whatsapp' && (connection.linkWaiting || status === 'closed' || status === 'logged_out')) {
    note = connection.linkWaiting ? 'Waiting for your phone · link it with a QR code' : 'Not linked to your phone';
    control = button(ui.linking ? 'Hide code' : 'Link WhatsApp', 'link', toggleLinking, { small: true, icon: 'link' });
  } else if (status === 'connecting' || status === 'starting') note = 'Connecting…';
  else if (status === 'closed' || status === 'logged_out') note = 'Not connected';
  else note = status;
  return h(
    'li',
    {},
    h(
      'div',
      { class: 'row' },
      mark(app),
      h('div', { class: 'row-main' }, h('p', { class: 'row-title' }, name), h('p', { class: 'row-note' }, note), resultLine(key)),
      control ? h('div', { class: 'row-end' }, control) : null,
    ),
    app === 'whatsapp' && ui.linking ? linkPanel() : null,
  );
}

function linkPanel(): HTMLElement {
  const code = ui.linkCode;
  return h(
    'div',
    { class: 'module-body link-panel' },
    code?.svg
      ? h('img', { class: 'qr', src: `data:image/svg+xml;base64,${btoa(code.svg)}`, alt: 'QR code to link WhatsApp' })
      : h('p', { class: 'muted' }, code?.status === 'open' ? 'Linked.' : 'Waiting for a code from WhatsApp…'),
    h('p', { class: 'muted' }, 'On your phone: WhatsApp, Settings, Linked devices, Link a device, then scan this code. It changes every minute.'),
  );
}

async function toggleLinking(): Promise<void> {
  ui.linking = !ui.linking;
  ui.linkCode = ui.linking ? await panel.linkCode() : null;
}

const mb = (bytes: number): string => String(Math.round(bytes / 1e6));

function modelsModule(state: PanelState): HTMLElement {
  const { present, downloading, error } = state.models;
  const ready = present?.speech === true && present.search;
  const row = (title: string, on: boolean | undefined, note: string) =>
    h(
      'li',
      { class: 'row' },
      h('div', { class: 'row-main' }, h('p', { class: 'row-title' }, title), h('p', { class: 'row-note' }, note)),
      on === undefined ? null : h('span', { class: `badge ${on ? 'badge-on' : 'badge-off'}` }, on ? 'Ready' : 'Not yet'),
    );
  let body: HTMLElement | null = null;
  if (downloading) {
    const percent = downloading.totalBytes > 0 ? Math.min(100, Math.floor((downloading.doneBytes / downloading.totalBytes) * 100)) : 0;
    // Set through the style object: the window's CSP refuses inline style attributes.
    const fill = h('span', { class: 'meter-fill' });
    fill.style.width = `${String(percent)}%`;
    body = h(
      'div',
      { class: 'module-body' },
      h('p', { class: 'num' }, `${downloading.step} · ${mb(downloading.doneBytes)} of ${mb(downloading.totalBytes)} MB`),
      h(
        'div',
        { class: 'meter', role: 'progressbar', 'aria-label': 'Model download', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(percent) },
        fill,
      ),
      h('p', { class: 'muted' }, 'You can close this window; the download carries on. The gateway restarts by itself when it is done.'),
    );
  } else if (present && !ready) {
    body = h(
      'div',
      { class: 'module-body' },
      h('p', {}, 'About 790 MB, downloaded once from Hugging Face and checked file by file. After that they run on this computer, offline: your voice notes never leave it.'),
      error ? h('p', { class: 'alarm-text', role: 'alert' }, error) : null,
      h('div', { class: 'actions' }, button(error ? 'Try again' : 'Download models', 'models', () => panel.downloadModels())),
    );
  }
  return module(
    'Voice notes and search',
    { id: 'models', aside: present ? (ready ? 'Ready' : undefined) : 'Checking…' },
    h(
      'ul',
      {},
      row('Voice notes to text', present?.speech, 'English voice notes become text; other languages are marked, not guessed'),
      row('Search by meaning', present?.search, 'Finds jobs by what they say, not only by exact words'),
    ),
    body,
  );
}

function connectionsModule(state: PanelState): HTMLElement {
  const live = state.live;
  const email = live?.emailAlerts;
  const agentNote = !live ? '–' : live.agentListening ? 'An agent is listening for new jobs' : 'No agent is listening';
  return module(
    'Connections',
    { id: 'connections' },
    h(
      'ul',
      {},
      appRow('whatsapp', state),
      appRow('telegram', state),
      h(
        'li',
        { class: 'row' },
        icon('mail'),
        h(
          'div',
          { class: 'row-main' },
          h('p', { class: 'row-title' }, 'Job alert emails'),
          h(
            'p',
            { class: 'row-note' },
            !email
              ? '–'
              : email.inboxes === 0
                ? 'No inboxes added'
                : `${String(email.inboxes)} inbox${email.inboxes === 1 ? '' : 'es'} on${email.failing > 0 ? ` · ${String(email.failing)} failing` : ''}`,
          ),
        ),
        email && email.failing > 0 ? h('span', { class: 'badge badge-alarm' }, 'Failing') : null,
      ),
      h(
        'li',
        { class: 'row' },
        icon('bot'),
        h('div', { class: 'row-main' }, h('p', { class: 'row-title' }, 'Your agent'), h('p', { class: 'row-note' }, agentNote)),
      ),
    ),
  );
}

function readsModule(state: PanelState): HTMLElement {
  const live = state.live;
  const total = live ? live.chats.length + live.sites.length + live.inboxes.length : 0;
  const section = (title: string, items: HTMLElement[], empty: string) => [
    h('h3', { class: 'subhead' }, title),
    items.length > 0 ? h('ul', {}, ...items) : h('p', { class: 'empty' }, empty),
  ];
  if (!live) {
    return module('What it reads', { id: 'reads' }, h('p', { class: 'empty' }, 'Start the gateway to see what it reads.'));
  }
  return module(
    'What it reads',
    { id: 'reads', aside: `${String(total)} source${total === 1 ? '' : 's'}` },
    h(
      'div',
      { class: 'list-scroll' },
      ...section(
        'Watched chats',
        live.chats.map((chat) =>
          h(
            'li',
            { class: 'row' },
            chat.platform === 'telegram' ? mark('telegram') : mark('whatsapp'),
            h('div', { class: 'row-main' }, h('p', { class: 'row-title' }, chat.name), h('p', { class: 'row-note' }, chat.role === 'self' ? 'Your own chat' : 'Job posts')),
          ),
        ),
        'No chats are watched. Choose them on the dashboard’s Sources page.',
      ),
      ...section(
        'Job websites',
        live.sites.map((site) =>
          h(
            'li',
            { class: 'row' },
            icon('globe'),
            h('div', { class: 'row-main' }, h('p', { class: 'row-title' }, site.name), h('p', { class: 'row-note' }, site.url)),
            site.enabled ? null : h('span', { class: 'badge badge-off' }, 'Off'),
          ),
        ),
        'No websites added.',
      ),
      ...section(
        'Job alert inboxes',
        live.inboxes.map((inbox) =>
          h(
            'li',
            { class: 'row' },
            icon('mail'),
            h('div', { class: 'row-main' }, h('p', { class: 'row-title' }, inbox.label)),
            inbox.failing ? h('span', { class: 'badge badge-alarm' }, 'Failing') : inbox.enabled ? null : h('span', { class: 'badge badge-off' }, 'Off'),
          ),
        ),
        'No inboxes added.',
      ),
    ),
  );
}

function pairingModule(state: PanelState): HTMLElement | null {
  const pairing = state.pairing;
  if (!pairing) return null;
  const seconds = Math.max(0, Math.round((Date.parse(pairing.expiresAt) - Date.now()) / 1000));
  return module(
    'A browser wants to pair',
    { id: 'pairing', className: 'is-active', aside: h('span', { class: 'num' }, `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, '0')} left`) },
    h(
      'div',
      { class: 'module-body' },
      h('p', { class: 'pair-code', 'aria-label': `Code ${pairing.code.split('').join(' ')}` }, pairing.code.slice(0, 3), h('span', { class: 'gap' }), pairing.code.slice(3)),
      h('p', {}, `${pairing.name} on ${pairing.origin} asked to use this gateway. Type this code there only if you opened that page yourself.`),
      h('p', { class: 'muted' }, 'If you did not, ignore it: the code ends by itself.'),
    ),
  );
}

function browsersModule(state: PanelState): HTMLElement {
  const browsers = state.live?.browsers ?? [];
  return module(
    'Paired browsers',
    { id: 'browsers', aside: state.live ? String(browsers.length) : undefined },
    browsers.length === 0
      ? h('p', { class: 'empty' }, 'No browser is paired. A browser pairs from the dashboard website with a code shown here.')
      : h(
          'ul',
          {},
          ...browsers.map((browser) => {
            const key = `remove-${browser.id}`;
            return h(
              'li',
              { class: 'row' },
              icon('monitor'),
              h(
                'div',
                { class: 'row-main' },
                h('p', { class: 'row-title' }, browser.name),
                h('p', { class: 'row-note' }, `${browser.origin} · used ${ago(browser.lastUsedAt)}`),
                resultLine(key),
              ),
              h(
                'div',
                { class: 'row-end' },
                button(
                  'Remove',
                  key,
                  async () => {
                    const result = await panel.removeBrowser(browser.id);
                    ui.results.set(key, { text: result.message, error: !result.ok });
                  },
                  { small: true },
                ),
              ),
            );
          }),
        ),
  );
}

function agentModule(state: PanelState): HTMLElement {
  return module(
    'Connect your agent',
    { id: 'agent' },
    h(
      'div',
      { class: 'module-body' },
      h('p', {}, 'Your AI agent reads jobs from this address with the agent key. It can read and record jobs; it cannot change what is watched or see your inboxes.'),
      h('code', { class: 'code-line num' }, `http://127.0.0.1:${String(state.port)}/api/guide`),
      h(
        'div',
        { class: 'actions' },
        button(
          'Copy agent key',
          'copy-key',
          async () => {
            await panel.copyAgentKey();
            ui.results.set('copy-key', { text: 'Copied. Paste it only into your own agent’s settings.', error: false });
          },
          { icon: 'copy' },
        ),
      ),
      resultLine('copy-key'),
    ),
  );
}

function activityModule(state: PanelState): HTMLElement {
  return module(
    'Activity',
    { id: 'activity', aside: 'Newest first' },
    state.activity.length === 0
      ? h('p', { class: 'empty' }, 'Nothing yet.')
      : h(
          'ol',
          { class: 'log', 'aria-label': 'What the gateway did, newest first' },
          ...state.activity.map((entry) =>
            h('li', { class: `is-${entry.level}` }, h('time', { datetime: entry.at }, time(entry.at)), h('span', {}, entry.text)),
          ),
        ),
  );
}

function settingsModule(state: PanelState): HTMLElement {
  return module(
    'On this computer',
    { id: 'settings' },
    h(
      'ul',
      {},
      h(
        'li',
        { class: 'row' },
        h(
          'div',
          { class: 'row-main' },
          h('p', { class: 'row-title' }, 'Start when I sign in'),
          h('p', { class: 'row-note' }, state.startAtLogin ? 'On · starts in the tray, without a window' : 'Off · start it yourself'),
        ),
        switchControl('Start when I sign in', 'login', state.startAtLogin, (next) => panel.setStartAtLogin(next)),
      ),
      h(
        'li',
        { class: 'row' },
        h(
          'div',
          { class: 'row-main' },
          h('p', { class: 'row-title' }, 'Delete all data'),
          h('p', { class: 'row-note' }, 'Removes everything the gateway saved on this computer, including the WhatsApp link. You confirm first.'),
          resultLine('delete'),
        ),
        h(
          'div',
          { class: 'row-end' },
          button(
            'Delete all data',
            'delete',
            async () => {
              const { deleted } = await panel.deleteAllData();
              if (deleted) ui.results.set('delete', { text: 'Everything was deleted. The gateway started again, empty.', error: false });
            },
            { small: true, icon: 'trash' },
          ),
        ),
      ),
    ),
  );
}

/** Redraws the page from the last state, keeping focus and the activity list's scroll where they were. */
function draw(): void {
  const state = last;
  if (!page || !runStatus || !state) return;
  const focusedKey = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.key : undefined;
  const logScroll = page.querySelector('.log')?.scrollTop ?? 0;

  runStatus.replaceChildren(
    h('span', { class: `dot ${state.run === 'running' ? 'is-on' : state.run === 'failed' ? 'is-alarm' : ''}`, 'aria-hidden': 'true' }),
    `Gateway ${RUN_WORDS[state.run].toLowerCase()}`,
  );
  page.replaceChildren(
    h(
      'header',
      { class: 'page-header' },
      h('h1', {}, 'Your gateway'),
      h('p', {}, 'It runs on this computer and reads only what is listed here. What it reads stays on this computer.'),
    ),
    pairingModule(state) ?? '',
    h(
      'div',
      { class: 'mosaic' },
      h('div', { class: 'stack span-5' }, statusModule(state), modelsModule(state), browsersModule(state), agentModule(state)),
      h('div', { class: 'stack span-7' }, connectionsModule(state), readsModule(state), activityModule(state), settingsModule(state)),
    ),
  );
  page.setAttribute('aria-busy', 'false');
  const log = page.querySelector('.log');
  if (log) log.scrollTop = logScroll;
  if (focusedKey) page.querySelector<HTMLElement>(`[data-key="${CSS.escape(focusedKey)}"]`)?.focus();
}

async function refresh(): Promise<void> {
  last = await panel.state();
  if (ui.linking && last.live?.whatsapp.status !== 'open') ui.linkCode = await panel.linkCode();
  if (last.live?.whatsapp.status === 'open') ui.linking = false;
  draw();
}

let queued = false;
panel.onChange(() => {
  if (queued) return;
  queued = true;
  setTimeout(() => {
    queued = false;
    void refresh();
  }, 250);
});
// Counts and the pairing countdown stay current while the window is open.
setInterval(() => {
  if (document.visibilityState === 'visible') void refresh();
}, 3_000);
void refresh();
