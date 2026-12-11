/**
 * Keeps the gateway running without a window: it starts when you log in and restarts after a crash.
 *   npm run autostart:install   set it up (or update it) and start it now
 *   npm run autostart:remove    stop it and take it away
 *   npm run autostart:status    whether it is set up and the gateway answers
 * Windows: the "WhatsApp AI Gateway" scheduled task. macOS: a LaunchAgent. Linux: a systemd user service.
 * The text of each is built in src/lib/autostart.ts. Logs go to data/logs/gateway.log either way.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { join } from 'node:path';
import { LINUX_UNIT, linuxUnit, MAC_LABEL, macPlist, WINDOWS_TASK_NAME, windowsRemoveScript, windowsTaskScript } from '../src/lib/autostart.js';

const root = join(import.meta.dirname, '..');
const command = process.argv[2];
const port = Number(process.env.PORT ?? 4100);
const host = process.env.HOST && process.env.HOST !== '0.0.0.0' ? process.env.HOST : '127.0.0.1';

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
      rmSync(linuxUnitPath, { force: true });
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
    run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', windowsRemoveScript()]);
    console.log(`Scheduled task "${WINDOWS_TASK_NAME}" stopped and removed.`);
  } else if (process.platform === 'darwin') {
    run('launchctl', ['bootout', `gui/${String(userInfo().uid)}/${MAC_LABEL}`], true);
    rmSync(macPlistPath, { force: true });
    console.log(`LaunchAgent ${MAC_LABEL} stopped and removed.`);
  } else {
    run('systemctl', ['--user', 'disable', '--now', LINUX_UNIT], true);
    rmSync(linuxUnitPath, { force: true });
    run('systemctl', ['--user', 'daemon-reload'], true);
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
