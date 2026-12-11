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
// The gateway reads HOST and PORT from .env, so the health check does too (the shell's values come second).
const envFile = join(root, '.env');
const settings = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {};
const port = Number(settings.PORT ?? process.env.PORT ?? 4100);
const rawHost = settings.HOST ?? process.env.HOST ?? '';
const listenHost = rawHost === '' || rawHost === '0.0.0.0' || rawHost === '::' ? '127.0.0.1' : rawHost;
/** IPv6 addresses go in brackets in a URL. */
const host = listenHost.includes(':') ? `[${listenHost}]` : listenHost;

const macPlistPath = join(homedir(), 'Library', 'LaunchAgents', `${MAC_LABEL}.plist`);
const linuxUnitPath = join(homedir(), '.config', 'systemd', 'user', LINUX_UNIT);

/** Runs a command and returns whether it worked; its output is shown unless quiet. */
function run(file: string, args: string[], quiet = false): boolean {
  const result = spawnSync(file, args, { stdio: quiet ? 'ignore' : 'inherit' });
  return result.status === 0;
}

/** Any HTTP answer (even 401) means a gateway is running on this computer. */
async function gatewayAnswers(): Promise<boolean> {
  try {
    await fetch(`http://${host}:${String(port)}/api/health`, { signal: AbortSignal.timeout(2000) });
    return true;
  } catch {
    return false;
  }
}

function stop(message: string): never {
  console.error(message);
  process.exit(1);
}

async function install(): Promise<void> {
  if (!existsSync(join(root, 'dist', 'server.js'))) stop('The gateway is not built yet. Run npm run setup first.');
  if (await gatewayAnswers()) {
    stop(
      `A gateway is already running on port ${String(port)}. Only one copy may run, so stop that one first (close its terminal, or npm run servers:stop), then run this again.`,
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
  console.log((await gatewayAnswers()) ? `Gateway: running on port ${String(port)}.` : 'Gateway: not running. See data/logs/gateway.log.');
}

if (command === 'install') await install();
else if (command === 'remove') remove();
else if (command === 'status') await status();
else stop('Usage: npm run autostart:install, autostart:remove or autostart:status');
