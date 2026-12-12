// H0 spike (throwaway): can Electron start the gateway, load its native modules, and store and read a job?
// Writes h0-report.json into the app's data folder and shows the same results in a small window.
const { app, BrowserWindow, Tray, Menu, nativeImage, shell, utilityProcess, ipcMain } = require('electron');
const { randomBytes } = require('node:crypto');
const { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, appendFileSync } = require('node:fs');
const { join } = require('node:path');

const PORT = 4150; // not 4100, so it never clashes with a gateway already running on this computer
const AUTO_QUIT = process.argv.includes('--report-and-quit');
const ICON = 'iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAACXBIWXMAAAPoAAAD6AG1e1JrAAAARUlEQVRYhe3XsREAMAhC0UzBUKzpoGaLpHmFvXcifE6m+3OOBeIEQ4T1hsuIwopHGFUcLyAJJBtQWli+iklUs1FO+1wHF5dRCHmkJIiVAAAAAElFTkSuQmCC';

if (!app.requestSingleInstanceLock()) app.quit();

let win;
let tray;
let gateway;
let quitting = false;
const report = { startedAt: new Date().toISOString(), steps: {} };

function dataDir() {
  const dir = join(app.getPath('userData'), 'gateway');
  mkdirSync(join(dir, 'data'), { recursive: true });
  return dir;
}

function setStep(name, value) {
  report.steps[name] = value;
  if (win && !win.isDestroyed()) win.webContents.send('status', report);
}

/** Spike only: keys in a plain file. The real app keeps them in the system keychain (Electron safeStorage). */
function secrets(dir) {
  const file = join(dir, 'secrets.json');
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  const value = { apiKey: randomBytes(32).toString('hex'), encryptionKey: randomBytes(32).toString('base64') };
  writeFileSync(file, JSON.stringify(value), { mode: 0o600 });
  return value;
}

/** Applies Prisma's migration SQL files with better-sqlite3 in the main process (no Prisma CLI in the app). */
function migrate(dir) {
  const Database = require('better-sqlite3');
  const db = new Database(join(dir, 'data', 'gateway.db'));
  db.exec('create table if not exists _desktop_migrations (name text primary key, applied_at text not null)');
  const done = new Set(db.prepare('select name from _desktop_migrations').all().map((r) => r.name));
  const root = join(__dirname, 'app', 'migrations');
  const names = readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  let applied = 0;
  for (const name of names) {
    if (done.has(name)) continue;
    const sql = readFileSync(join(root, name, 'migration.sql'), 'utf8');
    db.transaction(() => {
      db.exec(sql);
      db.prepare('insert into _desktop_migrations (name, applied_at) values (?, ?)').run(name, new Date().toISOString());
    })();
    applied += 1;
  }
  db.close();
  return { total: names.length, appliedNow: applied };
}

function runNativeCheck() {
  return new Promise((resolve) => {
    const child = utilityProcess.fork(join(__dirname, 'native-check.cjs'), [], { serviceName: 'Job Gateway native check' });
    const timer = setTimeout(() => { child.kill(); resolve({ timeout: { ok: false, detail: 'no answer in 60 s' } }); }, 60_000);
    child.on('message', (msg) => { clearTimeout(timer); resolve(msg); child.kill(); });
    child.on('exit', (code) => { clearTimeout(timer); resolve({ exit: { ok: false, detail: `exited with code ${code} before reporting` } }); });
  });
}

function startGateway(dir, keys) {
  const log = join(dir, 'gateway.log');
  const tail = [];
  gateway = utilityProcess.fork(join(__dirname, 'app', 'dist', 'server.js'), [], {
    cwd: dir,
    serviceName: 'Job Gateway',
    stdio: 'pipe',
    env: {
      ...process.env,
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      PORT: String(PORT),
      DATABASE_URL: 'file:./data/gateway.db',
      MEDIA_DIR: 'data/media',
      API_KEY: keys.apiKey,
      AUTH_ENCRYPTION_KEY: keys.encryptionKey,
      WHATSAPP_ENABLED: 'false',
      TELEGRAM_ENABLED: 'false',
      EMAIL_ALERTS_ENABLED: 'false',
      LOG_FORMAT: 'json',
    },
  });
  const keep = (chunk) => {
    const text = chunk.toString();
    appendFileSync(log, text);
    for (const line of text.split('\n').filter(Boolean)) {
      tail.push(line.slice(0, 400));
      if (tail.length > 30) tail.shift();
    }
  };
  gateway.stdout.on('data', keep);
  gateway.stderr.on('data', keep);
  gateway.on('exit', (code) => {
    gateway = undefined;
    if (!quitting) setStep('gatewayExited', { ok: false, detail: `gateway stopped with code ${code}`, lastLines: tail.slice(-10) });
  });
  return tail;
}

async function call(keys, path, init = {}) {
  const res = await fetch(`http://127.0.0.1:${PORT}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${keys.apiKey}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(10_000),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

async function waitForHealth(keys) {
  const started = Date.now();
  while (Date.now() - started < 90_000) {
    if (!gateway) break;
    try {
      const r = await call(keys, '/api/health');
      if (r.status === 200) return { ok: true, ms: Date.now() - started, detail: r.body && r.body.data };
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return { ok: false, ms: Date.now() - started, detail: 'no healthy answer' };
}

async function jobRoundTrip(keys) {
  const url = `https://example.com/jobs/h0-test-${Date.now()}`;
  const created = await call(keys, '/api/jobs', {
    method: 'POST',
    body: JSON.stringify({
      url,
      title: 'H0 spike test job',
      company: 'Example',
      description: 'A test listing created by the H0 desktop spike to prove the gateway can store and read a job.',
    }),
  });
  const data = created.body && created.body.data;
  const job = data && (data.job || data);
  if (!job || !job.id) return { ok: false, detail: `create answered ${created.status}: ${JSON.stringify(created.body).slice(0, 300)}` };
  const read = await call(keys, `/api/jobs/${job.id}`);
  const back = read.body && read.body.data;
  const ok = read.status === 200 && back && back.id === job.id && back.post && back.post.url === url;
  return { ok: Boolean(ok), detail: `created ${job.id}; read back ${read.status}, status "${back && back.status}", url ${back && back.post ? 'matches' : 'missing'}` };
}

function createWindow() {
  win = new BrowserWindow({
    width: 760,
    height: 640,
    title: 'Job Gateway (H0 spike)',
    webPreferences: { preload: join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadFile(join(__dirname, 'index.html'));
  win.webContents.on('did-finish-load', () => win.webContents.send('status', report));
  // Closing the window only hides it: the gateway keeps running and the tray icon says so.
  win.on('close', (e) => {
    if (!quitting) { e.preventDefault(); win.hide(); }
  });
}

function createTray(dir) {
  tray = new Tray(nativeImage.createFromDataURL(`data:image/png;base64,${ICON}`));
  tray.setToolTip('Job Gateway (H0 spike) is running');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Show', click: () => win.show() },
    { label: 'Open data folder', click: () => shell.openPath(dir) },
    { type: 'separator' },
    { label: 'Quit (stops the gateway)', click: () => app.quit() },
  ]));
  tray.on('click', () => win.show());
}

app.on('before-quit', () => {
  quitting = true;
  if (gateway) gateway.kill();
});
app.on('second-instance', () => win && win.show());
ipcMain.handle('open-data', () => shell.openPath(dataDir()));

app.whenReady().then(async () => {
  const dir = dataDir();
  report.dataDir = dir;
  report.packaged = app.isPackaged;
  report.platform = `${process.platform}-${process.arch}`;
  if (!AUTO_QUIT) { createWindow(); createTray(dir); }
  const keys = secrets(dir);

  try { setStep('migrations', { ok: true, detail: migrate(dir) }); } catch (e) { setStep('migrations', { ok: false, detail: String(e.message || e) }); }
  setStep('nativeModules', await runNativeCheck());
  const tail = startGateway(dir, keys);
  const health = await waitForHealth(keys);
  setStep('gatewayHealth', { ...health, ...(health.ok ? {} : { lastLines: tail.slice(-10) }) });
  if (health.ok) {
    try { setStep('jobRoundTrip', await jobRoundTrip(keys)); } catch (e) { setStep('jobRoundTrip', { ok: false, detail: String(e.message || e) }); }
  }

  const native = report.steps.nativeModules || {};
  report.allOk = Object.values(report.steps).every((s) => s.ok !== false) && Object.values(native).every((m) => m.ok !== false);
  report.finishedAt = new Date().toISOString();
  writeFileSync(join(dir, 'h0-report.json'), JSON.stringify(report, null, 2));
  setStep('report', { ok: true, detail: `saved to ${join(dir, 'h0-report.json')}` });
  console.log('H0-REPORT ' + JSON.stringify(report));
  if (AUTO_QUIT) {
    quitting = true;
    if (gateway) gateway.kill();
    app.exit(report.allOk ? 0 : 1);
  }
});

// Keep running in the tray when the window is closed.
app.on('window-all-closed', () => { if (AUTO_QUIT) app.quit(); });
