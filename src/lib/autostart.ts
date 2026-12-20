// The macOS and Linux files below are POSIX paths, built the same on any computer (tests run on Windows too).
import { posix } from 'node:path';

/**
 * What `npm run autostart:install` sets up so the gateway starts when the person logs in and restarts
 * after a crash, without a window to keep open. One per system:
 *   Windows: a scheduled task running scripts/run-gateway.cmd headless (the task the README describes);
 *   macOS: a LaunchAgent running scripts/run-gateway.sh;
 *   Linux: a systemd user service running scripts/run-gateway.sh.
 * These functions only build the text; scripts/autostart.ts writes and registers it.
 */

/** Kept from when the project was the WhatsApp AI Gateway, so installing again replaces an existing task. */
export const WINDOWS_TASK_NAME = 'WhatsApp AI Gateway';
export const MAC_LABEL = 'com.job-gateway';
export const LINUX_UNIT = 'job-gateway.service';

/** Quotes a value for a PowerShell single-quoted string. */
const ps = (value: string) => `'${value.replaceAll("'", "''")}'`;

/** Escapes text for an XML property list. */
const xml = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

/** systemd expands % specifiers in unit values, so a literal % is written %%. */
const unitText = (value: string) => value.replaceAll('%', '%%');

/** Quotes a value for a systemd command or Environment= line (double quotes, backslashes and quotes escaped). */
const unitQuote = (value: string) => `"${unitText(value).replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;

/**
 * PowerShell that registers (or replaces) the scheduled task: at log on, 30 s later, with no window.
 * conhost --headless matters: with Windows Terminal as the default console, a hidden start still opens a
 * window, and closing it stops the gateway.
 */
export function windowsTaskScript(projectRoot: string): string {
  return [
    `$action = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument '--headless cmd.exe /d /c scripts\\run-gateway.cmd' -WorkingDirectory ${ps(projectRoot)}`,
    '$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME',
    "$trigger.Delay = 'PT30S'",
    '$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero)',
    `Register-ScheduledTask -TaskName ${ps(WINDOWS_TASK_NAME)} -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null`,
    `Start-ScheduledTask -TaskName ${ps(WINDOWS_TASK_NAME)}`,
  ].join('; ');
}

export function windowsRemoveScript(): string {
  // A missing task is fine (nothing to remove); a task that cannot be removed fails the script (exit 1).
  const task = ps(WINDOWS_TASK_NAME);
  return (
    `$ErrorActionPreference = 'Stop'; if (Get-ScheduledTask -TaskName ${task} -ErrorAction SilentlyContinue) { ` +
    `Stop-ScheduledTask -TaskName ${task} -ErrorAction SilentlyContinue; Unregister-ScheduledTask -TaskName ${task} -Confirm:$false }`
  );
}

/** The LaunchAgent: starts at log in (RunAtLoad); the script itself restarts the gateway after a crash. */
export function macPlist(projectRoot: string, nodePath: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${MAC_LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/sh</string>
    <string>${xml(posix.join(projectRoot, 'scripts', 'run-gateway.sh'))}</string>
  </array>
  <key>WorkingDirectory</key>
  <string>${xml(projectRoot)}</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>NODE</key>
    <string>${xml(nodePath)}</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
</dict>
</plist>
`;
}

/** The systemd user service. The script restarts the gateway itself, so systemd does not. */
export function linuxUnit(projectRoot: string, nodePath: string): string {
  return `[Unit]
Description=Job gateway (reads job chats, sites and alert emails for your AI agent)
After=network-online.target

[Service]
Type=simple
WorkingDirectory=${unitText(projectRoot)}
Environment=${unitQuote(`NODE=${nodePath}`)}
ExecStart=/bin/sh ${unitQuote(posix.join(projectRoot, 'scripts', 'run-gateway.sh'))}
Restart=no

[Install]
WantedBy=default.target
`;
}
