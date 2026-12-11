// Stops this project's gateway and dashboard, and nothing else: only node processes listening on the
// gateway port (4100) or the dashboard port (4200) on this machine. Usage: npm run servers:stop (npm.cmd in PowerShell)
// Windows runs scripts/stop-servers.ps1; macOS and Linux find the listeners with lsof (or ss).
// With autostart on (npm run autostart:install), the supervisor starts the gateway again 15 s later
// (unless it stopped for good): run npm run autostart:remove first.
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

/** Process ids listening on a TCP port, from lsof, or from ss where lsof is missing; null if neither works. */
function listeners(port: number): number[] | null {
  const lsof = spawnSync('lsof', ['-t', `-iTCP:${String(port)}`, '-sTCP:LISTEN'], { encoding: 'utf8' });
  // lsof exits 1 with no output when nothing listens; it is missing when error is set.
  if (!lsof.error && (lsof.status === 0 || (lsof.status === 1 && lsof.stdout.trim() === ''))) {
    return lsof.stdout.split(/\s+/).filter(Boolean).map(Number);
  }
  const ss = output('ss', ['-ltnpH', `sport = :${String(port)}`]);
  if (ss === null) return null;
  return [...ss.matchAll(/pid=(\d+)/g)].map((match) => Number(match[1]));
}

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
};

/** Waits up to ms for every process to exit; returns those still running. */
async function waitForExit(pids: number[], ms: number): Promise<number[]> {
  const deadline = Date.now() + ms;
  let left = pids.filter(alive);
  while (left.length > 0 && Date.now() < deadline) {
    await new Promise((done) => setTimeout(done, 200));
    left = left.filter(alive);
  }
  return left;
}

const signalled: number[] = [];
for (const port of ports) {
  const pids = listeners(port);
  if (pids === null) {
    console.error('Cannot find what is listening: neither lsof nor ss works here. Install one of them (lsof is usual), or stop the gateway in its terminal.');
    process.exit(1);
  }
  for (const pid of new Set(pids)) {
    const name = (output('ps', ['-p', String(pid), '-o', 'comm=']) ?? '').trim();
    if (!/(^|\/)node$/.test(name) && !name.startsWith('next-server')) {
      console.log(`Port ${String(port)} is used by ${name || 'another program'}, not node; left alone.`);
      continue;
    }
    console.log(`Stopping ${String(pid)} on port ${String(port)} (${name})`);
    process.kill(pid, 'SIGTERM');
    signalled.push(pid);
  }
}
if (signalled.length === 0) {
  console.log('Nothing to stop: the gateway and dashboard are not running.');
  process.exit(0);
}

// The gateway shuts down cleanly in a few seconds; one that does not is killed.
let left = await waitForExit(signalled, 15_000);
for (const pid of left) {
  console.log(`${String(pid)} did not stop in 15 s; killing it.`);
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    // It exited meanwhile.
  }
}
left = await waitForExit(left, 5_000);
if (left.length > 0) {
  console.error(`Could not stop ${left.join(', ')}.`);
  process.exit(1);
}
console.log('Stopped.');
