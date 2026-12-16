/**
 * Keeps the gateway running without a window: it starts when you log in and restarts after a crash.
 *   npm run autostart:install   set it up (or update it) and start it now
 *   npm run autostart:remove    stop it and take it away
 *   npm run autostart:status    whether it is set up and the gateway answers
 * Windows: the "WhatsApp AI Gateway" scheduled task. macOS: a LaunchAgent. Linux: a systemd user service.
 * The text of each is built in src/lib/autostart.ts. Logs go to data/logs/gateway.log either way.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { LINUX_UNIT, linuxUnit, MAC_LABEL, macPlist, WINDOWS_TASK_NAME, windowsRemoveScript, windowsTaskScript } from '../src/lib/autostart.js';

const root = join(import.meta.dirname, '..');
const command = process.argv[2];
/** The health URL for a HOST and PORT, read as the gateway reads them (trimmed, any-address means this computer). */
function healthUrl(rawHost: string | undefined, rawPort: string | undefined): string {
  const listen = (rawHost ?? '').trim();
  const local = listen === '' || listen === '0.0.0.0' || listen === '::' ? '127.0.0.1' : listen;
  const host = local.includes(':') ? `[${local}]` : local; // IPv6 addresses go in brackets in a URL.
  return `http://${host}:${String(Number(rawPort?.trim() || 4100))}/api/health`;
}

// A gateway started from this shell uses the shell's HOST and PORT over .env (the npm scripts load .env with
// --env-file-if-exists, as npm start does). The background service does not get this shell's variables, so it
// uses .env alone. Check both, so a running copy is found either way.
const envFile = join(root, '.env');
const fileSettings = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {};
const healthUrls = [...new Set([healthUrl(process.env.HOST, process.env.PORT), healthUrl(fileSettings.HOST, fileSettings.PORT)])];

const macPlistPath = join(homedir(), 'Library', 'LaunchAgents', `${MAC_LABEL}.plist`);
const linuxUnitPath = join(homedir(), '.config', 'systemd', 'user', LINUX_UNIT);

/** Runs a command and returns whether it worked; its output is shown unless quiet. */
function run(file: string, args: string[], quiet = false): boolean {
  const result = spawnSync(file, args, { stdio: quiet ? 'ignore' : 'inherit' });
  return result.status === 0;
}

/** Any HTTP answer (even 401) means a gateway is running on this computer; returns where it answered. */
async function gatewayAnswers(): Promise<string | null> {
  for (const url of healthUrls) {
    try {
      await fetch(url, { signal: AbortSignal.timeout(2000) });
      return url.replace('/api/health', '');
    } catch {
      // Not there; try the next address.
    }
  }
  return null;
}

function stop(message: string): never {
  console.error(message);
  process.exit(1);
}

async function install(): Promise<void> {
  if (!existsSync(join(root, 'dist', 'server.js'))) stop('The gateway is not built yet. Run npm run setup first.');
  const running = await gatewayAnswers();
  if (running) {
    stop(
      `A gateway is already running at ${running}. Only one copy may run, so stop that one first (close its terminal, or npm run servers:stop), then run this again.`,
    );
  }

  if (process.platform === 'win32') {
    if (!run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', windowsTaskScript(root)])) stop('Could not register the scheduled task (see above).');
    console.log(`Scheduled task "${WINDOWS_TASK_NAME}" registered and started. It starts the gateway 30 s after you log on.`);
  } else if (process.platform === 'darwin') {
    mkdirSync(join(homedir(), 'Library', 'LaunchAgents'), { recursive: true });
    writeFileSync(macPlistPath, macPlist(root, process.execPath));
    const domain = `gui/${String(userInfo().uid)}`;
    run('launchctl', ['bootout', `${domain}/${MAC_LABEL}`], true);
    if (!run('launchctl', ['bootstrap', domain, macPlistPath])) {
      rmSync(macPlistPath, { force: true });
      stop('Could not load the LaunchAgent (see above); nothing was left installed.');
    }
    console.log(`LaunchAgent ${MAC_LABEL} installed and started. It starts the gateway when you log in.`);
  } else {
    // show-environment needs the user's systemd session, which systemctl alone does not prove (containers, WSL).
    if (!run('systemctl', ['--user', 'show-environment'], true)) {
      stop('No systemd user session here (common in containers and WSL), so the gateway cannot start by itself. Run it in a terminal you keep open: npm start.');
    }
    mkdirSync(join(homedir(), '.config', 'systemd', 'user'), { recursive: true });
    writeFileSync(linuxUnitPath, linuxUnit(root, process.execPath));
    if (!run('systemctl', ['--user', 'daemon-reload']) || !run('systemctl', ['--user', 'enable', '--now', LINUX_UNIT])) {
      // Undo the enable too, or a dangling link to the deleted unit stays behind.
      run('systemctl', ['--user', 'disable', '--now', LINUX_UNIT], true);
      rmSync(linuxUnitPath, { force: true });
      run('systemctl', ['--user', 'daemon-reload'], true);
      stop(`Could not start ${LINUX_UNIT} (see above); nothing was left installed.`);
    }
    console.log(
      `systemd user service ${LINUX_UNIT} installed and started. It starts when you log in. To keep it running after you log out too: loginctl enable-linger ${userInfo().username}`,
    );
  }
  console.log('Logs: data/logs/gateway.log. It stops for good when the gateway needs you (a WhatsApp unlink); start it again after fixing that with npm run autostart:install.');
}

function remove(): void {
  if (process.platform === 'win32') {
    if (!run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', windowsRemoveScript()])) {
      stop(`Could not remove the scheduled task "${WINDOWS_TASK_NAME}" (see above). Remove it in Task Scheduler, or run this again as the same user.`);
    }
    console.log(`Scheduled task "${WINDOWS_TASK_NAME}" stopped and removed.`);
  } else if (process.platform === 'darwin') {
    if (!existsSync(macPlistPath)) {
      console.log('Autostart is not set up; nothing to remove.');
      return;
    }
    const domain = `gui/${String(userInfo().uid)}`;
    // bootout fails when the agent is not loaded, which is fine; it must not be loaded afterwards.
    run('launchctl', ['bootout', `${domain}/${MAC_LABEL}`], true);
    if (run('launchctl', ['print', `${domain}/${MAC_LABEL}`], true)) {
      stop(`Could not stop the LaunchAgent ${MAC_LABEL}; left ${macPlistPath} in place. Try again, or log out and in.`);
    }
    rmSync(macPlistPath, { force: true });
    console.log(`LaunchAgent ${MAC_LABEL} stopped and removed.`);
  } else {
    if (!existsSync(linuxUnitPath)) {
      console.log('Autostart is not set up; nothing to remove.');
      return;
    }
    if (!run('systemctl', ['--user', 'disable', '--now', LINUX_UNIT])) {
      stop(`Could not stop ${LINUX_UNIT} (see above); left ${linuxUnitPath} in place.`);
    }
    rmSync(linuxUnitPath, { force: true });
    if (!run('systemctl', ['--user', 'daemon-reload'])) stop('Removed the unit, but systemctl --user daemon-reload failed (see above).');
    console.log(`systemd user service ${LINUX_UNIT} stopped and removed.`);
  }
}

async function status(): Promise<void> {
  const installed =
    process.platform === 'win32'
      ? run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Get-ScheduledTask -TaskName '${WINDOWS_TASK_NAME}' -ErrorAction Stop | Out-Null`], true)
      : process.platform === 'darwin'
        ? existsSync(macPlistPath)
        : existsSync(linuxUnitPath);
  console.log(installed ? 'Autostart: set up.' : 'Autostart: not set up (npm run autostart:install).');
  const running = await gatewayAnswers();
  console.log(running ? `Gateway: running at ${running}.` : 'Gateway: not running. See data/logs/gateway.log.');
}

if (command === 'install') await install();
else if (command === 'remove') remove();
else if (command === 'status') await status();
else stop('Usage: npm run autostart:install, autostart:remove or autostart:status');
