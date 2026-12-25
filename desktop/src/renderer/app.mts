import type { ChatApp, LinkCode, NoticeKinds, PanelApi, PanelState } from '../shared/types.js';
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
  telegramOpen: false,
  /** The list of what to be told about. */
  noticesOpen: false,
  /** Folds that are open, by key. */
  open: new Set<string>(),
  /** What is typed in the window's fields, kept across redraws (never the password). */
  fields: new Map<string, string>(),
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

function button(
  label: string,
  key: string,
  onClick: () => Promise<void>,
  options: { primary?: boolean; small?: boolean; icon?: LineIcon; iconOnly?: boolean; disabled?: boolean } = {},
): HTMLElement {
  const classes = ['button', options.primary ? 'primary' : '', options.small ? 'sm' : '', options.iconOnly ? 'icon-only' : ''].filter(Boolean).join(' ');
  // An icon-only button keeps its label for screen readers and as a tooltip.
  const element = h(
    'button',
    { class: classes, type: 'button', 'data-key': key, disabled: options.disabled === true || ui.busy.has(key), ...(options.iconOnly ? { 'aria-label': label, title: label } : {}) },
    options.icon ? icon(options.icon) : null,
    options.iconOnly ? null : label,
  );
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
  running: 'On',
  stopped: 'Off',
  failed: 'Needs you',
};

/** Something opened by its own words and kept open across redraws (native <details>). */
function fold(key: string, label: string, ...children: Child[]): HTMLElement {
  const details = h('details', { class: 'fold', open: ui.open.has(key) }, h('summary', { 'data-key': key }, label, icon('chevron')), h('div', { class: 'fold-body' }, ...children));
  details.addEventListener('toggle', () => {
    if ((details as HTMLDetailsElement).open) ui.open.add(key);
    else ui.open.delete(key);
  });
  return details;
}

/** The top of the window: whether it is on, in a sentence, and the one thing to do next. */
function statusHeader(state: PanelState): HTMLElement {
  const running = state.run === 'running' || state.run === 'starting';
  const title = { starting: 'Starting…', running: 'Job Gateway is on', stopped: 'Job Gateway is off', failed: 'Job Gateway stopped' }[state.run];
  return h(
    'header',
    { class: 'page-header', id: 'status' },
    h(
      'div',
      { class: 'page-title' },
      h('h1', {}, title),
      h('p', {}, running ? 'It reads only what is listed here, and what it reads stays on this computer.' : 'Nothing is being read. Your saved jobs and settings stay on this computer.'),
      state.runNote ? h('p', { class: 'alarm-text' }, state.runNote) : null,
      state.installWarning ? h('p', { class: 'alarm-text' }, state.installWarning) : null,
    ),
    h(
      'div',
      { class: 'actions' },
      running
        ? button('Open my jobs', 'open-jobs', () => panel.openWebsite(), { primary: signInNote(state) === null })
        : button('Turn on', 'start', () => panel.start(), { primary: true, icon: 'power' }),
      running ? button('Turn off', 'stop', () => panel.stop(), { icon: 'power' }) : null,
    ),
  );
}

/** Rarely needed facts, in the settings. */
function aboutRow(state: PanelState): HTMLElement {
  return h(
    'li',
    { class: 'row row-fold' },
    fold(
      'about',
      'Technical details',
      h(
        'dl',
        { class: 'facts' },
        h('dt', {}, 'Address'),
        h('dd', { class: 'num' }, `127.0.0.1:${String(state.port)} (this computer only)`),
        h('dt', {}, 'Data folder'),
        h('dd', {}, state.dataDir),
        h('dt', {}, 'Last message'),
        h('dd', { class: 'num' }, state.live ? ago(state.live.lastMessageReceivedAt) : '–'),
        h('dt', {}, 'On since'),
        h('dd', { class: 'num' }, state.startedAt ? time(state.startedAt) : '–'),
      ),
      h('div', { class: 'actions' }, button('Open data folder', 'open-data', () => panel.openDataFolder(), { small: true })),
    ),
  );
}

/** A connection's note while the gateway says nothing about it: it is off, or only just starting. */
const notRunning = (state: PanelState, words: string): string => (state.run === 'starting' || state.run === 'running' ? 'Starting…' : words);

function appRow(app: ChatApp, state: PanelState): HTMLElement {
  const name = app === 'whatsapp' ? 'WhatsApp' : 'Telegram';
  const connection = state.live?.[app];
  const status = connection?.status ?? 'off';
  const key = `pause-${app}`;
  let note: string;
  let control: HTMLElement | null = null;
  if (!connection) note = notRunning(state, 'Not read while Job Gateway is off');
  else if (status === 'paused') {
    note = `Paused ${ago(connection.pausedAt)}. New messages are not being read`;
    control = switchControl(`Read ${name}`, key, false, async (next) => {
      const result = await panel.setPaused(app, !next);
      ui.results.set(key, { text: result.message, error: !result.ok });
    });
  } else if (status === 'open') {
    note = `On and watching ${String(connection.watching)} chat${connection.watching === 1 ? '' : 's'}`;
    control = switchControl(`Read ${name}`, key, true, async (next) => {
      const result = await panel.setPaused(app, !next);
      ui.results.set(key, { text: result.message, error: !result.ok });
    });
  } else if (status === 'off' && app === 'telegram') {
    note = state.telegram.appSaved ? 'Not linked to your Telegram account yet' : 'Not set up';
    control = ui.telegramOpen
      ? button('Close', 'telegram-open', toggleTelegram, { small: true })
      : button('Link Telegram', 'telegram-open', toggleTelegram, { small: true, icon: 'link' });
  } else if (status === 'off') note = 'Turned off';
  else if (app === 'whatsapp' && (connection.linkWaiting || status === 'closed' || status === 'logged_out')) {
    note = connection.linkWaiting ? 'Not linked yet. Link it by scanning a QR code with your phone' : 'Not linked to your phone';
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
    app === 'telegram' && (ui.telegramOpen || state.telegram.login) ? telegramPanel(state) : null,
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
  const noSearch = present?.searchSupported === false;
  const ready = present?.speech === true && (present.search || noSearch);
  const row = (title: string, on: boolean | undefined, note: string, off = 'Not yet') =>
    h(
      'li',
      { class: 'row' },
      h('div', { class: 'row-main' }, h('p', { class: 'row-title' }, title), h('p', { class: 'row-note' }, note)),
      on === undefined ? null : h('span', { class: `badge ${on ? 'badge-on' : 'badge-off'}` }, on ? 'Ready' : off),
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
      h('p', { class: 'muted' }, 'You can close this window and the download keeps going. Job Gateway restarts by itself when it finishes.'),
    );
  } else if (present && !ready) {
    body = h(
      'div',
      { class: 'module-body' },
      h('p', {}, 'Both need one download of about 790 MB. After that they work on this computer, so your voice notes never leave it.'),
      error ? h('p', { class: 'alarm-text', role: 'alert' }, error) : null,
      h('div', { class: 'actions' }, button(error ? 'Try again' : 'Download', 'models', () => panel.downloadModels())),
    );
  }
  return module(
    'Voice notes and search',
    { id: 'models', aside: present ? undefined : 'Checking…' },
    h(
      'ul',
      {},
      row('Voice notes to text', present?.speech, 'Writes out what is said in English voice notes'),
      noSearch
        ? row('Search', false, 'This computer cannot run it. Everything else works.', 'Not available')
        : row('Search', present?.search, 'Finds a post even if it used other words'),
    ),
    body,
  );
}

async function toggleTelegram(): Promise<void> {
  ui.telegramOpen = !ui.telegramOpen;
  if (!ui.telegramOpen) await panel.cancelTelegramLogin();
}

/** A labelled field whose value survives redraws. */
function field(key: string, label: string, attrs: Record<string, string | boolean>, hint?: string): HTMLElement {
  const input = h('input', { class: 'input', id: `field-${key}`, 'data-key': key, ...attrs }) as HTMLInputElement;
  if (attrs.type !== 'password') {
    input.value = ui.fields.get(key) ?? '';
    input.addEventListener('input', () => {
      ui.fields.set(key, input.value);
    });
  }
  return h('div', { class: 'field' }, h('label', { for: `field-${key}` }, label), input, hint ? h('p', { class: 'row-note' }, hint) : null);
}

function formText(data: FormData, name: string): string {
  const value = data.get(name);
  return typeof value === 'string' ? value : '';
}

function form(key: string, onSubmit: (data: FormData) => Promise<void>, ...children: Child[]): HTMLElement {
  const element = h('form', { class: 'stack-form', novalidate: true }, ...children);
  element.addEventListener('submit', (event) => {
    event.preventDefault();
    const data = new FormData(element as HTMLFormElement);
    void act(key, () => onSubmit(data));
  });
  return element;
}

function submit(label: string, key: string): HTMLElement {
  return h('button', { class: 'button', type: 'submit', 'data-key': `${key}-submit`, disabled: ui.busy.has(key) }, label);
}

function telegramPanel(state: PanelState): HTMLElement {
  const login = state.telegram.login;
  const body = (...children: Child[]) => h('div', { class: 'module-body link-panel' }, ...children);
  const cancel = button('Cancel', 'telegram-cancel', () => panel.cancelTelegramLogin(), { small: true });

  if (!state.telegram.appSaved) {
    return body(
      h('p', {}, 'Telegram asks each program that reads your chats for its own API ID and hash. Make them once:'),
      h(
        'ol',
        { class: 'steps' },
        h('li', {}, 'Open ', h('a', { href: 'https://my.telegram.org', target: '_blank', rel: 'noreferrer' }, 'my.telegram.org'), ' and sign in with your phone number.'),
        h('li', {}, 'Choose API development tools and fill in any app name, for example Job Gateway.'),
        h('li', {}, 'Copy the api_id and api_hash it shows into the boxes below.'),
      ),
      form(
        'telegram-app',
        async (data) => {
          const result = await panel.saveTelegramApp(formText(data, 'apiId'), formText(data, 'apiHash'));
          ui.results.set('telegram-app', { text: result.message, error: !result.ok });
          if (result.ok) {
            ui.results.delete('telegram-app');
            await panel.startTelegramLogin();
          }
        },
        field('apiId', 'API ID', { name: 'apiId', inputmode: 'numeric', autocomplete: 'off', spellcheck: 'false' }),
        field('apiHash', 'API hash', { name: 'apiHash', autocomplete: 'off', spellcheck: 'false' }, 'Kept encrypted on this computer and only ever sent to Telegram.'),
        resultLine('telegram-app'),
        h('div', { class: 'actions' }, submit('Save and link', 'telegram-app')),
      ),
    );
  }
  if (!login) {
    return body(
      h('p', {}, 'You will scan a QR code with Telegram on your phone. Only the link is kept, encrypted, and your password is never saved.'),
      h(
        'div',
        { class: 'actions' },
        button('Show the QR code', 'telegram-start', () => panel.startTelegramLogin()),
        button('Change API ID and hash', 'telegram-forget', () => panel.forgetTelegramApp()),
      ),
    );
  }
  switch (login.stage) {
    case 'starting':
      return body(h('p', { class: 'muted', role: 'status' }, 'Asking Telegram for a code…'), h('div', { class: 'actions' }, cancel));
    case 'qr':
      return body(
        login.svg ? h('img', { class: 'qr', src: `data:image/svg+xml;base64,${btoa(login.svg)}`, alt: 'QR code to link Telegram' }) : null,
        h('p', { class: 'muted' }, 'On your phone: Telegram, Settings, Devices, Link Desktop Device, then scan this code. It changes every 30 seconds.'),
        h('div', { class: 'actions' }, cancel),
      );
    case 'password':
      return body(
        h('p', {}, 'Your Telegram account has a two-step verification password. Type it to finish linking.'),
        login.wrongPassword ? h('p', { class: 'alarm-text', role: 'alert' }, 'That password was not accepted. Try again.') : null,
        form(
          'telegram-password',
          async (data) => {
            await panel.sendTelegramPassword(formText(data, 'password'));
          },
          field('password', 'Password', { name: 'password', type: 'password', autocomplete: 'current-password' }, login.hint ? `Your hint: ${login.hint}` : 'Only sent to Telegram, and never saved.'),
          h('div', { class: 'actions' }, submit('Continue', 'telegram-password'), cancel),
        ),
      );
    case 'checking':
      return body(h('p', { class: 'muted', role: 'status' }, 'Checking with Telegram…'));
    case 'linked':
      return body(h('p', { role: 'status' }, `${login.message ?? 'Linked.'} The gateway is restarting to read Telegram; choose which chats to watch on the dashboard.`));
    case 'failed':
      return body(
        h('p', { class: 'alarm-text', role: 'alert' }, login.message ?? 'Linking stopped.'),
        h(
          'div',
          { class: 'actions' },
          button('Try again', 'telegram-start', () => panel.startTelegramLogin()),
          button('Change API ID and hash', 'telegram-forget', () => panel.forgetTelegramApp()),
          cancel,
        ),
      );
  }
}

/** Turned on and off on the website, where the owner is signed in; here it only says how it is doing. */
function websiteCopyRow(live: PanelState['live']): HTMLElement | null {
  const copy = live?.websiteCopy;
  if (!copy) return null;
  const note =
    copy.state === 'on'
      ? `Updated ${ago(copy.syncedAt)}`
      : copy.state === 'starting'
        ? 'Copying your website jobs for the first time'
        : 'Off. You can turn it on from the Gateway page on the website';
  return h(
    'li',
    { class: 'row' },
    icon('globe'),
    h(
      'div',
      { class: 'row-main' },
      h('p', { class: 'row-title' }, 'Website jobs on your phone'),
      h('p', { class: 'row-note' }, copy.problem ? `${note}. The last try did not work, so it is trying again` : note),
    ),
  );
}

function connectionsModule(state: PanelState): HTMLElement {
  const live = state.live;
  const email = live?.emailAlerts;
  const agentNote = !live ? notRunning(state, 'Waits until you turn Job Gateway on') : live.agentListening ? 'Running, and waiting for new jobs' : 'Not running';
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
              ? notRunning(state, 'Not checked while Job Gateway is off')
              : email.inboxes === 0
                ? 'No inboxes added'
                : `${String(email.inboxes)} inbox${email.inboxes === 1 ? '' : 'es'} on${email.failing > 0 ? `, ${String(email.failing)} not working` : ''}`,
          ),
        ),
        email && email.failing > 0 ? h('span', { class: 'badge badge-alarm' }, 'Not working') : null,
      ),
      h(
        'li',
        { class: 'row' },
        icon('bot'),
        h('div', { class: 'row-main' }, h('p', { class: 'row-title' }, 'Your agent'), h('p', { class: 'row-note' }, agentNote)),
      ),
      websiteCopyRow(live),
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
    return module('What it reads', { id: 'reads' }, h('p', { class: 'empty' }, 'Turn Job Gateway on to see what it reads.'));
  }
  return module(
    'What it reads',
    { id: 'reads', aside: `${String(total)} source${total === 1 ? '' : 's'}` },
    h(
      'div',
      { class: 'list-scroll' },
      ...section(
        'Chats',
        live.chats.map((chat) =>
          h(
            'li',
            { class: 'row' },
            chat.platform === 'telegram' ? mark('telegram') : mark('whatsapp'),
            h('div', { class: 'row-main' }, h('p', { class: 'row-title' }, chat.name), chat.role === 'self' ? h('p', { class: 'row-note' }, 'Messages you send yourself') : null),
          ),
        ),
        'None yet. Choose them on the website, under Sources.',
      ),
      ...section(
        'Job websites',
        live.sites.map((site) =>
          h(
            'li',
            { class: 'row' },
            icon('globe'),
            h('div', { class: 'row-main' }, h('p', { class: 'row-title' }, site.name), null),
            site.enabled ? null : h('span', { class: 'badge badge-off' }, 'Off'),
          ),
        ),
        'None yet.',
      ),
      ...section(
        'Email inboxes',
        live.inboxes.map((inbox) =>
          h(
            'li',
            { class: 'row' },
            icon('mail'),
            h('div', { class: 'row-main' }, h('p', { class: 'row-title' }, inbox.label)),
            inbox.failing ? h('span', { class: 'badge badge-alarm' }, 'Not working') : inbox.enabled ? null : h('span', { class: 'badge badge-off' }, 'Off'),
          ),
        ),
        'None yet.',
      ),
    ),
  );
}

function pairingModule(state: PanelState): HTMLElement | null {
  const pairing = state.pairing;
  if (!pairing) return null;
  const seconds = Math.max(0, Math.round((Date.parse(pairing.expiresAt) - Date.now()) / 1000));
  return module(
    'A browser wants to connect',
    { id: 'pairing', className: 'needs-owner', aside: h('span', { class: 'num' }, `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, '0')} left`) },
    h(
      'div',
      { class: 'module-body' },
      h(
        'div',
        { class: 'pair-row' },
        h('p', { class: 'pair-code', 'aria-label': `Code ${pairing.code.split('').join(' ')}` }, pairing.code.slice(0, 3), h('span', { class: 'gap' }), pairing.code.slice(3)),
        button(
          'Copy code',
          'copy-pairing-code',
          async () => {
            await panel.copyPairingCode();
            ui.results.set('copy-pairing-code', { text: 'Copied. Paste it on the page that asked.', error: false });
          },
          { icon: 'copy', iconOnly: true },
        ),
      ),
      resultLine('copy-pairing-code'),
      h('p', {}, `${pairing.name} on ${pairing.origin} asked to connect. Type this code there only if you opened that page yourself.`),
      h('p', { class: 'muted' }, 'If you did not, ignore it: the code ends by itself.'),
    ),
  );
}

function browsersModule(state: PanelState): HTMLElement {
  const browsers = state.live?.browsers ?? [];
  return module(
    'Connected browsers',
    { id: 'browsers', aside: state.live ? String(browsers.length) : undefined },
    browsers.length === 0
      ? h('p', { class: 'empty' }, 'None yet. Open the website, press Show me the code, and type the code that appears here.')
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
                h('p', { class: 'row-note' }, `${new URL(browser.origin).host}, used ${ago(browser.lastUsedAt)}`),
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

/** Why the agent is waiting, in the owner's words; null once it may work (or while the gateway is stopped). */
function signInNote(state: PanelState): string | null {
  const account = state.live?.account;
  if (!account || account.agentAllowed) return null;
  if (account.reason === 'removed') return 'This computer was removed from your account, so your agent is waiting. Sign in again to start it.';
  if (account.reason === 'expired') return 'The website could not be reached for a week, so your agent is waiting. Open it and sign in to start it again.';
  return 'First, sign in with Google on the website. Use Chrome or Edge on this computer. Your chats and emails stay here.';
}

function agentModule(state: PanelState): HTMLElement {
  // Only a running gateway knows whether the owner has signed in, which comes before connecting an agent.
  if (!state.live) {
    return module('Connect your agent', { id: 'agent' }, h('div', { class: 'module-body' }, h('p', {}, notRunning(state, 'Turn Job Gateway on first. Then you can connect your agent here.'))));
  }
  const waiting = signInNote(state);
  return module(
    'Connect your agent',
    { id: 'agent', ...(waiting ? { className: 'needs-owner' } : {}) },
    h(
      'div',
      { class: 'module-body' },
      waiting ? h('p', { role: 'status' }, waiting) : null,
      waiting
        ? h('div', { class: 'actions' }, button('Sign in on the website', 'open-website', () => panel.openWebsite(), { primary: true }))
        : null,
      ...(waiting
        ? []
        : [
      h(
        'p',
        {},
        'Copy these instructions and paste them into the AI you use on this computer, for example Claude Code, Codex or Cursor. It then works through your jobs for you.',
      ),
      h('p', { class: 'row-note' }, "They hold your private key, so paste them only into your own AI. An AI chat on a website can't use them."),
      h(
        'div',
        { class: 'actions' },
        button(
          'Copy agent instructions',
          'copy-instructions',
          async () => {
            const result = await panel.copyAgentInstructions();
            ui.results.set('copy-instructions', { text: result.message, error: !result.ok });
          },
          { icon: 'copy', primary: !state.live.agentListening },
        ),
      ),
      resultLine('copy-instructions'),
          ]),
    ),
  );
}

function activityModule(state: PanelState): HTMLElement {
  const [latest] = state.activity;
  return h(
    'section',
    { class: 'module', id: 'activity', 'aria-label': 'Activity' },
    fold(
      'activity',
      latest ? `Activity: ${latest.text}` : 'Activity',
      state.activity.length === 0
        ? h('p', { class: 'empty' }, 'Nothing yet.')
        : h(
            'ol',
            { class: 'log', 'aria-label': 'What Job Gateway did, newest first' },
            ...state.activity.map((entry) => h('li', { class: `is-${entry.level}` }, h('time', { datetime: entry.at }, time(entry.at)), h('span', {}, entry.text))),
          ),
    ),
  );
}

/** The Updates row: this version, then what the last check found and what can be done about it. */
function updateRow(state: PanelState): HTMLElement {
  const update = state.update;
  const checkNow = button('Check now', 'update-check', () => panel.checkForUpdates(), { small: true, icon: 'refresh' });
  const checked = update.checkedAt ? ` (checked ${time(update.checkedAt)})` : '';
  let note: Child;
  let end: Child = checkNow;
  let more: Child = null;

  if (update.mode === 'off') {
    note = 'Updates are checked only in the installed app on Windows and Mac.';
    end = null;
  } else if (update.stage === 'checking') {
    note = 'Checking for a newer version…';
    end = null;
  } else if (update.stage === 'downloading') {
    note = `Downloading version ${update.newVersion ?? ''}… ${String(update.percent ?? 0)}%`;
    end = null;
  } else if (update.stage === 'ready') {
    note = `Version ${update.newVersion ?? ''} is ready. Restart to install it now, or it installs when you quit. It takes a few minutes.`;
    end = button('Restart to update', 'update-restart', () => panel.restartToUpdate(), { small: true, primary: true, icon: 'refresh' });
  } else if (update.stage === 'available') {
    note = `Version ${update.newVersion ?? ''} is available${checked}.`;
    end = button('Download update', 'update-download', () => panel.openUpdateDownload(), { small: true, primary: true, icon: 'download' });
    more = h(
      'ol',
      { class: 'steps row-note' },
      h('li', {}, 'Quit Job Gateway (menu bar icon, Quit).'),
      h('li', {}, 'Open the download and drag Job Gateway onto Applications. Choose Replace.'),
      h('li', {}, 'Open it. When macOS blocks it, go to System Settings, Privacy & Security, and click Open Anyway.'),
      h('li', {}, 'Your chats, jobs, links and keys are kept.'),
    );
  } else if (update.stage === 'error') {
    note = h('span', { class: 'is-error-text' }, update.message ?? 'The update check failed.');
  } else if (update.stage === 'up-to-date') {
    note = `Up to date${checked}.`;
  } else {
    note = update.mode === 'install' ? 'Checks for a new version a minute after it starts and every 6 hours after that, and installs it when you quit.' : 'Checks for a new version a minute after it starts and every 6 hours after that.';
  }

  return h(
    'li',
    { class: 'row' },
    h('div', { class: 'row-main' }, h('p', { class: 'row-title' }, 'Updates · ', h('span', { class: 'num' }, `version ${update.version}`)), h('p', { class: 'row-note' }, note), more),
    end ? h('div', { class: 'row-end' }, end) : null,
  );
}

const NOTICE_LABELS: [keyof NoticeKinds, string][] = [
  ['drafts', 'A draft is waiting for my approval'],
  ['answers', 'My agent finds an interview or a job offer in my email'],
  ['signIn', 'A job website needs me to sign in'],
  ['connections', 'WhatsApp, Telegram or an email inbox stops working'],
  ['newJobs', 'New jobs have come in (one notification a day at most)'],
];

/** The Notifications row: one switch, and what to be told about, closed until asked for. */
function notificationsRow({ notifications: { supported, on, kinds } }: PanelState): HTMLElement {
  const open = on && ui.noticesOpen;
  const toggle = h('button', { class: 'text-button', type: 'button', 'data-key': 'notices-open', 'aria-expanded': String(open) }, open ? 'Close' : 'Choose what to be told about');
  toggle.addEventListener('click', () => {
    ui.noticesOpen = !ui.noticesOpen;
    draw();
  });
  const choice = ([kind, label]: [keyof NoticeKinds, string]) => {
    const key = `notice-${kind}`;
    const box = h('input', { type: 'checkbox', 'data-key': key, checked: kinds[kind], disabled: ui.busy.has(key) });
    box.addEventListener('change', () => {
      void act(key, () => panel.setNotifications({ kinds: { [kind]: !kinds[kind] } }));
    });
    return h('label', { class: 'check-row' }, box, h('span', {}, label));
  };
  return h(
    'li',
    { class: 'row row-top' },
    h(
      'div',
      { class: 'row-main' },
      h('p', { class: 'row-title' }, 'Notifications'),
      h(
        'p',
        { class: 'row-note' },
        !supported ? 'This computer cannot show them.' : on ? 'On. We tell you when something needs you, even when this window is closed' : 'Off. Open Job Gateway to see what needs you',
      ),
      supported && on ? toggle : null,
      open
        ? h(
            'fieldset',
            { class: 'checks' },
            h('legend', {}, 'Tell me when'),
            ...NOTICE_LABELS.map(choice),
            button(
              'Show a test notification',
              'notice-test',
              async () => {
                await panel.testNotification();
                ui.results.set('notice-test', { text: "Sent. If you don't see it, allow notifications from Job Gateway in your computer's settings.", error: false });
              },
              { small: true },
            ),
            resultLine('notice-test'),
          )
        : null,
    ),
    supported ? switchControl('Notifications', 'notices', on, (next) => panel.setNotifications({ on: next })) : null,
  );
}

function settingsModule(state: PanelState): HTMLElement {
  return module(
    'On this computer',
    { id: 'settings' },
    h(
      'ul',
      {},
      updateRow(state),
      h(
        'li',
        { class: 'row' },
        h(
          'div',
          { class: 'row-main' },
          h('p', { class: 'row-title' }, 'Start when I sign in'),
          h('p', { class: 'row-note' }, state.startAtLogin ? 'On. It starts quietly, without opening this window' : 'Off. You open Job Gateway yourself'),
        ),
        switchControl('Start when I sign in', 'login', state.startAtLogin, (next) => panel.setStartAtLogin(next)),
      ),
      h(
        'li',
        { class: 'row' },
        h(
          'div',
          { class: 'row-main' },
          h('p', { class: 'row-title' }, 'Quit Job Gateway'),
          h('p', { class: 'row-note' }, 'Turns it off and closes it. If you only close the window, it keeps running in the background.'),
        ),
        h('div', { class: 'row-end' }, button('Quit', 'quit', () => panel.quit(), { small: true })),
      ),
      notificationsRow(state),
      h(
        'li',
        { class: 'row' },
        h(
          'div',
          { class: 'row-main' },
          h('p', { class: 'row-title' }, 'Bring in an older copy'),
          h('p', { class: 'row-note' }, 'If you ran Job Gateway from its project folder before, bring its jobs and messages here. Stop that copy first.'),
          resultLine('import'),
        ),
        h(
          'div',
          { class: 'row-end' },
          button(
            'Import…',
            'import',
            async () => {
              const result = await panel.importGateway();
              if (result.message) ui.results.set('import', { text: result.message, error: !result.ok });
            },
            { small: true, icon: 'folder' },
          ),
        ),
      ),
      h(
        'li',
        { class: 'row' },
        h(
          'div',
          { class: 'row-main' },
          h('p', { class: 'row-title' }, 'Delete all data'),
          h('p', { class: 'row-note' }, 'Removes everything saved on this computer, including the WhatsApp link. We ask you to confirm first.'),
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
              if (deleted) ui.results.set('delete', { text: 'Everything was deleted. Job Gateway started again, empty.', error: false });
            },
            { small: true, icon: 'trash' },
          ),
        ),
      ),
      aboutRow(state),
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
    RUN_WORDS[state.run],
  );
  page.replaceChildren(
    statusHeader(state),
    pairingModule(state) ?? '',
    h(
      'div',
      { class: 'mosaic' },
      // Left, in the order a new owner goes: start the agent (sign in), link the apps, the browsers that
      // paired. Right: what it reads, the optional download, this computer's settings and what happened. On a narrow window the left column comes first, so the steps stay in that order.
      h('div', { class: 'stack span-5' }, agentModule(state), connectionsModule(state), browsersModule(state)),
      h('div', { class: 'stack span-7' }, readsModule(state), modelsModule(state), settingsModule(state), activityModule(state)),
    ),
  );
  page.setAttribute('aria-busy', 'false');
  const log = page.querySelector('.log');
  if (log) log.scrollTop = logScroll;
  if (focusedKey) page.querySelector<HTMLElement>(`[data-key="${CSS.escape(focusedKey)}"]`)?.focus();
}

/** What the page was last drawn from. */
let drawn = '';

async function refresh(): Promise<void> {
  last = await panel.state();
  if (ui.linking && last.live?.whatsapp.status !== 'open') ui.linkCode = await panel.linkCode();
  if (last.live?.whatsapp.status === 'open') ui.linking = false;
  if (last.live?.telegram.status === 'open' && !last.telegram.login) ui.telegramOpen = false;
  // The same as on screen: redrawing would only cut off a hover or a fold that is opening. Times move once a minute.
  const shown = JSON.stringify([last, ui.linking, ui.telegramOpen, ui.linkCode, Math.floor(Date.now() / 60_000)]);
  if (shown === drawn && !last.pairing) return;
  // Never redraw under someone typing: it would move the caret (and a password field would empty).
  if (document.activeElement instanceof HTMLInputElement && document.activeElement.type !== 'checkbox' && page?.contains(document.activeElement)) return;
  drawn = shown;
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
