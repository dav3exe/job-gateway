// Stops this project's gateway and dashboard, and nothing else: only node processes listening on the
// gateway port (4100) or the dashboard port (4200) on this machine. Usage: npm run servers:stop (npm.cmd in PowerShell)
// Windows runs scripts/stop-servers.ps1; macOS and Linux find the listeners with lsof (or ss).
// With autostart on (npm run autostart:install), the gateway comes back 15 s later: stop it with
// npm run autostart:remove instead.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const ports = [4100, 4200];

if (process.platform === 'win32') {
  const script = join(import.meta.dirname, 'stop-servers.ps1');
  const result = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script], { stdio: 'inherit' });
  process.exit(result.status ?? 1);
}

const output = (file: string, args: string[]): string | null => {
  const result = spawnSync(file, args, { encoding: 'utf8' });
  return result.status === 0 ? result.stdout : null;
};

/** Process ids listening on a TCP port, from lsof, or from ss where lsof is missing. */
function listeners(port: number): number[] {
  const lsof = output('lsof', ['-t', `-iTCP:${String(port)}`, '-sTCP:LISTEN']);
  if (lsof !== null) return lsof.split(/\s+/).filter(Boolean).map(Number);
  const ss = output('ss', ['-ltnpH', `sport = :${String(port)}`]) ?? '';
  return [...ss.matchAll(/pid=(\d+)/g)].map((match) => Number(match[1]));
}

let stopped = 0;
for (const port of ports) {
  for (const pid of new Set(listeners(port))) {
    const name = (output('ps', ['-p', String(pid), '-o', 'comm=']) ?? '').trim();
    if (!/(^|\/)node$/.test(name) && !name.startsWith('next-server')) {
      console.log(`Port ${String(port)} is used by ${name || 'another program'}, not node; left alone.`);
      continue;
    }
    console.log(`Stopping ${String(pid)} on port ${String(port)} (${name})`);
    process.kill(pid, 'SIGTERM');
    stopped += 1;
  }
}
if (stopped === 0) console.log('Nothing to stop: the gateway and dashboard are not running.');
