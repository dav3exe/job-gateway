import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, shell, Tray } from 'electron';
import type { ChatApp, PanelState } from '../shared/types.js';
import { GatewayApi } from './gateway-api.js';
import { GatewayProcess } from './gateway-process.js';
import { copyGatewayData, portInUse, readImportSource } from './import-gateway.js';
import { forgetTelegramApp, loadKeys, loadTelegramApp, saveKeys, saveTelegramApp, type GatewayKeys, type TelegramApp } from './keys.js';
import { TelegramLogin } from './telegram-login.js';
import { Models } from './models.js';
import { accountUrl, dashboardOrigins } from './origins.js';
import { agentInstructions } from './agent-instructions.js';
import { installWarning } from './install-location.js';
import { Updater } from './updater.js';
import { Notifier } from './notifier.js';

/** The hosted dashboard calls the gateway here, so it is the default; JOB_GATEWAY_PORT moves it (tests, a second copy). */
const PORT = Number(process.env.JOB_GATEWAY_PORT ?? 4100);
const startedHidden = (): boolean =>
  process.argv.includes('--hidden') || (process.platform === 'darwin' && app.getLoginItemSettings().wasOpenedAtLogin);
const SCREENSHOTS = process.argv.includes('--screenshots');
const ROOT = join(__dirname, '..', '..');

// JOB_GATEWAY_DATA_DIR keeps a test run's data apart from the real one.
if (process.env.JOB_GATEWAY_DATA_DIR) app.setPath('userData', process.env.JOB_GATEWAY_DATA_DIR);
// A second copy hands over to the first (second-instance shows its window) and exits at once: app.quit() would
// still reach whenReady, which starts a gateway and migrates the database the first copy is using.
const firstCopy = app.requestSingleInstanceLock();
if (!firstCopy) app.exit(0);
// Windows shows an app's notifications only under the id its installer gave the Start menu entry (package.json, appId).
// A copy run from the project has its own: sharing it makes Windows call the installed app "Electron", with no icon.
if (process.platform === 'win32') app.setAppUserModelId(app.isPackaged ? 'dev.jobgateway.desktop' : 'dev.jobgateway.desktop.test');

let window: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let keys: GatewayKeys | null = null;
let telegramApp: TelegramApp | null = null;
let live: PanelState['live'] = null;
let toldAboutTray = false;

const dataDir = (): string => {
  const dir = join(app.getPath('userData'), 'gateway');
  mkdirSync(dir, { recursive: true });
  return dir;
};

const changed = () => {
  // While quitting, the gateway reports its stop after the window has closed; a closed window takes no messages.
  if (window && !window.isDestroyed()) window.webContents.send('panel:changed');
  updateTray();
};

const gateway = new GatewayProcess({
  appDir: join(ROOT, 'app'),
  dataDir: dataDir(),
  port: PORT,
  dashboardOrigins: dashboardOrigins(dataDir(), !app.isPackaged),
  accountUrl: accountUrl(!app.isPackaged),
  onChange: () => {
    if (gateway.pairing) showWindow();
    changed();
  },
  onGaveUp: () => {
    notifier.gatewayStopped();
  },
});

const models = new Models(join(ROOT, 'app'), dataDir(), () => {
  changed();
});

const updater = new Updater({
  onChange: () => {
    changed();
  },
  note: (level, text) => {
    gateway.note(level, text);
  },
});

const api = new GatewayApi(
  () => gateway.url,
  () => keys?.apiKey ?? '',
);

const notifier = new Notifier({
  dir: dataDir(),
  api,
  running: () => gateway.run === 'running',
  open: (path) => {
    if (path === null) showWindow();
    else void shell.openExternal(new URL(path, accountUrl(!app.isPackaged)).href);
  },
});

async function refreshLive(): Promise<void> {
  if (gateway.run !== 'running') {
    live = null;
    return;
  }
  try {
    live = await api.live();
  } catch {
    // Keep the last answer for a moment; a stopped gateway shows as stopped through its run state.
  }
}

async function state(): Promise<PanelState> {
  await refreshLive();
  return {
    run: gateway.run,
    runNote: gateway.runNote,
    port: PORT,
    dataDir: dataDir(),
    startedAt: gateway.startedAt?.toISOString() ?? null,
    startAtLogin: app.getLoginItemSettings().openAtLogin,
    live,
    pairing: gateway.pairing && Date.parse(gateway.pairing.expiresAt) > Date.now() ? gateway.pairing : null,
    activity: gateway.activity.slice(0, 100),
    models: models.state,
    telegram: { appSaved: telegramApp !== null, login: telegramLogin.state },
    update: updater.state,
    notifications: notifier.state,
    installWarning: app.isPackaged ? installWarning(process.execPath, process.platform) : null,
  };
}

async function startGateway(): Promise<void> {
  try {
    keys = await loadKeys(dataDir());
    telegramApp = await loadTelegramApp(dataDir());
  } catch (error) {
    gateway.note('error', error instanceof Error ? error.message : String(error));
    return;
  }
  await gateway.start(keys, telegramApp);
  changed();
}

async function restartGateway(): Promise<void> {
  if (gateway.run === 'running' || gateway.run === 'starting') await gateway.stop();
  await startGateway();
}

const telegramLogin = new TelegramLogin(
  join(ROOT, 'app'),
  dataDir(),
  () => {
    changed();
  },
  async () => {
    gateway.note('info', 'Telegram linked');
    await restartGateway();
  },
);

/** Set once the window has loaded; before that, an activation is the launch itself. */
let windowReady = false;

function showWindow(): void {
  if (!window) return;
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

function createWindow(): void {
  window = new BrowserWindow({
    width: 1200,
    height: 860,
    minWidth: 480,
    minHeight: 560,
    show: false,
    title: 'Job Gateway',
    // The installed app takes its icon from the executable; this one covers running from the project and Linux.
    icon: join(ROOT, 'assets', 'icon.png'),
    backgroundColor: '#f7f8fa',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  void window.loadFile(join(ROOT, 'build', 'renderer', 'index.html'));
  window.once('ready-to-show', () => {
    windowReady = true;
    if (!startedHidden()) window?.show();
  });
  // Links (a paired site, the guide) open in the person's own browser, never inside the app.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://127.0.0.1')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });
  window.on('closed', () => {
    window = null;
  });
  // Closing the window keeps the gateway running in the tray; Quit stops it.
  window.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    window?.hide();
    // A one-time note that it is still running (Windows shows tray balloons; macOS keeps it in the menu bar).
    if (!toldAboutTray && tray && process.platform === 'win32') {
      toldAboutTray = true;
      tray.displayBalloon({ title: 'Job Gateway is still running', content: 'It keeps reading in the background. Use the tray icon to open it or quit.' });
    }
  });
}

/**
 * macOS gets a black and transparent picture, which it colours to suit a light or dark menu bar (the "Template"
 * ending tells it to). Every other system gets the colour icon.
 */
function trayIcon(): Electron.NativeImage {
  const name = process.platform === 'darwin' ? 'trayTemplate.png' : 'tray.png';
  const image = nativeImage.createFromPath(join(ROOT, 'assets', name));
  return image.isEmpty() ? nativeImage.createEmpty() : image;
}

function updateTray(): void {
  if (!tray) return;
  const words: Record<PanelState['run'], string> = {
    starting: 'starting',
    running: 'running',
    stopped: 'stopped',
    failed: 'stopped. Open it to see why.',
  };
  tray.setToolTip(`Job Gateway: ${words[gateway.run]}`);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open Job Gateway', click: showWindow },
      ...updateTrayItems(),
      { type: 'separator' },
      gateway.run === 'running' || gateway.run === 'starting'
        ? { label: 'Turn off', click: () => void gateway.stop() }
        : { label: 'Turn on', click: () => void startGateway() },
      { label: 'Open data folder', click: () => void shell.openPath(dataDir()) },
      { type: 'separator' },
      {
        label: 'Quit (also turns it off)',
        click: () => {
          app.quit();
        },
      },
    ]),
  );
}

/** "Restart to update" once a Windows update is ready; "Download version x" once a Mac one is found. */
function updateTrayItems(): Electron.MenuItemConstructorOptions[] {
  const { stage, newVersion } = updater.state;
  if (updater.readyToInstall && newVersion) {
    return [
      {
        label: `Restart to update (version ${newVersion})`,
        click: () => {
          updater.restartToUpdate();
        },
      },
    ];
  }
  if (stage === 'available' && newVersion) return [{ label: `Download version ${newVersion}`, click: () => void updater.openDownload() }];
  return [];
}

function createTray(): void {
  tray = new Tray(trayIcon());
  tray.on('click', showWindow);
  updateTray();
}

async function deleteAllData(): Promise<{ deleted: boolean }> {
  const options = {
    type: 'warning' as const,
    buttons: ['Cancel', 'Delete everything'],
    defaultId: 0,
    cancelId: 0,
    title: 'Delete all data',
    message: 'Delete everything the gateway stored on this computer?',
    detail:
      'This removes saved messages, jobs, pictures, voice notes, your profile and its documents, the notes on how you like things done, the WhatsApp and Telegram links, alert inboxes, paired browsers and the agent key. It cannot be undone. The gateway then starts again, empty. The downloaded speech and search models are kept: they hold none of your data.',
  };
  const { response } = window ? await dialog.showMessageBox(window, options) : await dialog.showMessageBox(options);
  if (response !== 1) return { deleted: false };
  await gateway.stop();
  const dir = dataDir();
  // Everything but the models (shared, about 790 MB, none of the user's data).
  const data = join(dir, 'data');
  if (existsSync(data)) {
    for (const name of readdirSync(data)) if (name !== 'models') rmSync(join(data, name), { recursive: true, force: true });
  }
  telegramLogin.cancel();
  telegramApp = null;
  for (const name of ['gateway.log', 'gateway.log.1', 'keys.bin', 'telegram-app.bin', 'notifications.json', 'screenshots']) rmSync(join(dir, name), { recursive: true, force: true });
  keys = null;
  live = null;
  notifier.forget();
  gateway.activity.length = 0;
  gateway.note('info', 'All data deleted');
  await startGateway();
  return { deleted: true };
}

/**
 * Brings in a gateway that was run from its project folder: its data and keys (import-gateway.ts). The owner
 * picks the folder and confirms; the old gateway must be stopped, since WhatsApp allows one live link.
 */
async function importGateway(): Promise<{ ok: boolean; message: string }> {
  const pick = { title: 'Choose the gateway folder (the job-gateway project, with .env and data)', properties: ['openDirectory' as const] };
  const picked = window ? await dialog.showOpenDialog(window, pick) : await dialog.showOpenDialog(pick);
  const folder = picked.filePaths[0];
  if (picked.canceled || !folder) return { ok: false, message: '' };

  let source;
  try {
    source = readImportSource(folder);
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
  const confirm = {
    type: 'warning' as const,
    buttons: ['Cancel', 'Import'],
    defaultId: 1,
    cancelId: 0,
    title: 'Import a gateway',
    message: 'Replace what this app holds with the gateway in that folder?',
    detail:
      'Its messages, jobs, pictures, WhatsApp and Telegram links, inboxes and keys come here. What this app held now is kept in a folder named data.before-import, not deleted. Afterwards run only this app: the old one would fight it over the WhatsApp link.',
  };
  const { response } = window ? await dialog.showMessageBox(window, confirm) : await dialog.showMessageBox(confirm);
  if (response !== 1) return { ok: false, message: '' };

  await gateway.stop();
  telegramLogin.cancel();
  if (await portInUse(source.port)) {
    await startGateway();
    return { ok: false, message: `Something is still running on port ${String(source.port)}: stop the old gateway (close its terminal or npm start), then import again.` };
  }
  try {
    const kept = copyGatewayData(source, dataDir());
    await saveKeys(dataDir(), source.keys);
    if (source.telegram) await saveTelegramApp(dataDir(), source.telegram);
    gateway.note('info', kept ? 'Gateway imported (earlier data kept beside it)' : 'Gateway imported');
  } catch (error) {
    gateway.note('error', `Import failed: ${error instanceof Error ? error.message : String(error)}`);
    await startGateway();
    return { ok: false, message: `The import stopped: ${error instanceof Error ? error.message : String(error)}` };
  }
  await startGateway();
  await models.check();
  return { ok: true, message: 'Imported. The gateway started with your data; WhatsApp and Telegram reconnect on their own.' };
}

ipcMain.handle('panel:state', () => state());
ipcMain.handle('panel:start', () => startGateway());
ipcMain.handle('panel:stop', () => gateway.stop());
ipcMain.handle('panel:quit', () => {
  app.quit();
});
ipcMain.handle('panel:set-paused', (_event, chatApp: unknown, paused: unknown) => {
  if ((chatApp !== 'whatsapp' && chatApp !== 'telegram') || typeof paused !== 'boolean') return { ok: false, message: 'Not a chat app.' };
  return api.setPaused(chatApp satisfies ChatApp, paused);
});
ipcMain.handle('panel:link-code', () => api.linkCode());
ipcMain.handle('panel:remove-browser', (_event, id: unknown) => {
  if (typeof id !== 'string' || id.length === 0 || id.length > 64) return { ok: false, message: 'Not a paired browser.' };
  return api.removeBrowser(id);
});
ipcMain.handle('panel:set-start-at-login', (_event, on: unknown) => {
  // Windows passes --hidden at sign-in; macOS reports wasOpenedAtLogin instead.
  app.setLoginItemSettings({ openAtLogin: on === true, args: ['--hidden'] });
  changed();
});
ipcMain.handle('panel:set-notifications', (_event, change: unknown) => {
  notifier.set(change);
  changed();
});
ipcMain.handle('panel:test-notification', () => {
  notifier.test();
});
ipcMain.handle('panel:open-data-folder', async () => {
  await shell.openPath(dataDir());
});
ipcMain.handle('panel:copy-agent-instructions', async () => {
  await refreshLive();
  if (!keys || !live) return { ok: false, message: 'Turn Job Gateway on first.' };
  // The gateway refuses the key until then anyway; handing it out would only confuse the agent.
  if (!live.account.agentAllowed) return { ok: false, message: 'Sign in on the website first.' };
  const text = await agentInstructions({ key: keys.agentApiKey, port: PORT, exe: process.execPath, appDir: join(ROOT, 'app'), platform: process.platform });
  await clipboard.writeText(text);
  return { ok: true, message: 'Copied. Paste them into your AI and send.' };
});
ipcMain.handle('panel:open-website', () => shell.openExternal(accountUrl(!app.isPackaged)));
// Only the code on screen now; nothing once it has ended.
ipcMain.handle('panel:copy-pairing-code', async () => {
  if (gateway.pairing) await clipboard.writeText(gateway.pairing.code);
});
ipcMain.handle('panel:import-gateway', () => importGateway());
ipcMain.handle('panel:delete-all-data', async () => {
  const result = await deleteAllData();
  await models.check();
  return result;
});
// Telegram: the owner's API ID and hash first (from my.telegram.org), then the QR code and maybe a password.
ipcMain.handle('panel:telegram-app', async (_event, apiId: unknown, apiHash: unknown) => {
  const id = typeof apiId === 'string' ? apiId.trim() : '';
  const hash = typeof apiHash === 'string' ? apiHash.trim().toLowerCase() : '';
  if (!/^\d{1,12}$/.test(id) || Number(id) <= 0) return { ok: false, message: 'The API ID is a number, as my.telegram.org shows it.' };
  if (!/^[a-f0-9]{32}$/.test(hash)) return { ok: false, message: 'The API hash is 32 letters and digits (0 to 9, a to f).' };
  telegramApp = { apiId: Number(id), apiHash: hash };
  await saveTelegramApp(dataDir(), telegramApp);
  changed();
  return { ok: true, message: 'Saved.' };
});
ipcMain.handle('panel:telegram-start', () => {
  if (!keys || !telegramApp) return;
  telegramLogin.start(gateway.env(keys, telegramApp));
});
ipcMain.handle('panel:telegram-password', (_event, password: unknown) => {
  if (typeof password === 'string' && password.length > 0 && password.length <= 256) telegramLogin.sendPassword(password);
});
ipcMain.handle('panel:telegram-cancel', () => {
  telegramLogin.cancel();
});
// Only before Telegram is linked: a linked gateway keeps the ID and hash its session was made with.
ipcMain.handle('panel:telegram-forget-app', () => {
  if (live?.telegram.status === 'open') return;
  telegramLogin.cancel();
  forgetTelegramApp(dataDir());
  telegramApp = null;
  changed();
});
// The gateway looks for the models when it starts, so a running gateway restarts to use them.
ipcMain.handle('panel:update-check', () => updater.check());
ipcMain.handle('panel:update-restart', () => {
  updater.restartToUpdate();
});
ipcMain.handle('panel:update-download', () => updater.openDownload());
ipcMain.handle('panel:download-models', async () => {
  if (!(await models.download())) return;
  gateway.note('info', models.state.present?.searchSupported === false ? 'Voice notes are ready' : 'Voice notes and search by meaning are ready');
  if (gateway.run === 'running') await restartGateway();
});

app.on('second-instance', showWindow);
// macOS: opening the app again (Finder, Dock, Launchpad) while it runs in the menu bar activates it rather
// than starting a second copy, so show the window then. macOS also activates it once at launch, before the
// window has loaded; that one is ignored, so a copy started hidden at sign-in stays hidden.
app.on('activate', () => {
  if (windowReady) showWindow();
});
app.on('before-quit', () => {
  quitting = true;
});
app.on('will-quit', (event) => {
  // The gateway stops before anything else, so it is never cut off mid-write; then a downloaded update (Windows)
  // starts installing, and replaces the app once this process has gone.
  event.preventDefault();
  // stop() also cancels a restart that is waiting, and returns at once when nothing runs.
  void gateway.stop().finally(() => {
    updater.installOnQuit();
    app.exit(0);
  });
});
// The app lives in the tray; closing every window does not quit it.
app.on('window-all-closed', () => undefined);

/** Saves pictures of the window at several widths (for checking the layout), then quits. */
async function takeScreenshots(): Promise<void> {
  const target = window;
  if (!target) return;
  const out = join(dataDir(), 'screenshots');
  mkdirSync(out, { recursive: true });
  // Let the first state arrive and render.
  await new Promise((resolve) => setTimeout(resolve, 4_000));
  for (const width of [480, 768, 1024, 1280, 1920]) {
    target.setContentSize(width, 1000);
    await new Promise((resolve) => setTimeout(resolve, 1_200));
    const height = Number(await target.webContents.executeJavaScript('document.documentElement.scrollHeight'));
    target.setContentSize(width, Math.min(Math.max(height, 600), 4000));
    await new Promise((resolve) => setTimeout(resolve, 800));
    const overflow = Boolean(await target.webContents.executeJavaScript('document.documentElement.scrollWidth > window.innerWidth'));
    // A window cannot be taller than the screen: start the picture at the top of the page.
    await target.webContents.executeJavaScript('window.scrollTo(0, 0)');
    const image = await target.webContents.capturePage();
    writeFileSync(join(out, `panel-${String(width)}.png`), image.toPNG());
    console.log(`SCREENSHOT ${String(width)} overflowX=${String(overflow)} height=${String(height)}`);
  }
  // The model download, when the models are missing: click it and wait for the gateway to restart with them.
  const downloading = Boolean(
    await target.webContents.executeJavaScript(
      "(() => { const b = document.querySelector('[data-key=\"models\"]'); if (b) b.click(); return Boolean(b); })()",
    ),
  );
  if (downloading) {
    const deadline = Date.now() + 15 * 60_000;
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    while ((models.state.downloading || gateway.run !== 'running') && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
    target.setContentSize(1280, 1000);
    await new Promise((resolve) => setTimeout(resolve, 4_000));
    writeFileSync(join(out, 'panel-models.png'), (await target.webContents.capturePage()).toPNG());
    console.log(`SCREENSHOT models present=${JSON.stringify(models.state.present)} error=${String(models.state.error)}`);
  }
  // Telegram linking with a made-up API ID and hash: Telegram refuses them, which the window must show.
  const telegramOpened = Boolean(
    await target.webContents.executeJavaScript(
      "(() => { const b = document.querySelector('[data-key=\"telegram-open\"]'); if (b) b.click(); return Boolean(b); })()",
    ),
  );
  if (telegramOpened && !telegramApp) {
    target.setContentSize(1280, 1400);
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    writeFileSync(join(out, 'panel-telegram-form.png'), (await target.webContents.capturePage()).toPNG());
    await target.webContents.executeJavaScript(`(() => {
      for (const [key, value] of [['apiId', '1234567'], ['apiHash', '0123456789abcdef0123456789abcdef']]) {
        const input = document.querySelector('[data-key="' + key + '"]');
        input.value = value;
        input.dispatchEvent(new Event('input'));
      }
      document.querySelector('[data-key="telegram-app-submit"]').click();
    })()`);
    const deadline = Date.now() + 60_000;
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    while (telegramLogin.state && telegramLogin.state.stage !== 'failed' && telegramLogin.state.stage !== 'qr' && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
    await new Promise((resolve) => setTimeout(resolve, 3_500));
    writeFileSync(join(out, 'panel-telegram-result.png'), (await target.webContents.capturePage()).toPNG());
    console.log(`SCREENSHOT telegram stage=${String(telegramLogin.state?.stage)} message=${String(telegramLogin.state?.message)}`);
    telegramLogin.cancel();
  }
  // The WhatsApp link panel, when a QR code is waiting.
  const opened = Boolean(
    await target.webContents.executeJavaScript(
      "(() => { const b = document.querySelector('[data-key=\"link\"]'); if (b) b.click(); return Boolean(b); })()",
    ),
  );
  if (opened) {
    target.setContentSize(1280, 1600);
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    writeFileSync(join(out, 'panel-link.png'), (await target.webContents.capturePage()).toPNG());
    console.log('SCREENSHOT link');
  }
  console.log(`SCREENSHOTS ${out}`);
}

void app.whenReady().then(async () => {
  if (!firstCopy) return;
  Menu.setApplicationMenu(null);
  createWindow();
  createTray();
  void models.check();
  if (!SCREENSHOTS) {
    updater.start();
    notifier.start();
  }
  const starting = startGateway();
  if (SCREENSHOTS) {
    await starting;
    window?.webContents.send('panel:changed');
    await takeScreenshots();
    app.quit();
  }
});
