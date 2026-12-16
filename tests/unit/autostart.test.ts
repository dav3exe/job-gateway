import { describe, expect, it } from 'vitest';
import { linuxUnit, macPlist, WINDOWS_TASK_NAME, windowsRemoveScript, windowsTaskScript } from '../../src/lib/autostart.js';

describe('windowsTaskScript', () => {
  it('registers the headless task at log on, 30 s later, from the project folder', () => {
    const script = windowsTaskScript("C:\\Users\\Ada O'Neil\\job-gateway");
    expect(script).toContain("-Execute 'conhost.exe' -Argument '--headless cmd.exe /d /c scripts\\run-gateway.cmd'");
    expect(script).toContain("-WorkingDirectory 'C:\\Users\\Ada O''Neil\\job-gateway'");
    expect(script).toContain('-AtLogOn');
    expect(script).toContain("$trigger.Delay = 'PT30S'");
    expect(script).toContain(`Register-ScheduledTask -TaskName '${WINDOWS_TASK_NAME}'`);
    expect(script).toContain('-Force');
  });

  it('removes the same task', () => {
    expect(windowsRemoveScript()).toContain(`Unregister-ScheduledTask -TaskName '${WINDOWS_TASK_NAME}' -Confirm:$false`);
  });
});

describe('macPlist', () => {
  it('runs the supervisor at log in with the node it was installed with, escaping XML', () => {
    const plist = macPlist('/Users/ada/R&D/job-gateway', '/opt/homebrew/bin/node');
    expect(plist).toContain('<string>/Users/ada/R&amp;D/job-gateway/scripts/run-gateway.sh</string>');
    expect(plist).toContain('<key>NODE</key>\n    <string>/opt/homebrew/bin/node</string>');
    expect(plist).toContain('<key>RunAtLoad</key>\n  <true/>');
    expect(plist).not.toContain('R&D');
  });
});

describe('linuxUnit', () => {
  it('runs the supervisor from the project folder, quoting paths and escaping % for systemd', () => {
    const unit = linuxUnit('/home/ada/my jobs/100%', '/usr/bin/node');
    expect(unit).toContain('WorkingDirectory=/home/ada/my jobs/100%%\n');
    expect(unit).toContain('Environment="NODE=/usr/bin/node"');
    expect(unit).toContain('ExecStart=/bin/sh "/home/ada/my jobs/100%%/scripts/run-gateway.sh"');
    expect(unit).toContain('Restart=no');
    expect(unit).toContain('WantedBy=default.target');
  });
});
