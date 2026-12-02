import { writeFileSync } from 'node:fs';

type CounterGroup = Record<string, number>;

/** Counts what the spike sees, so FINDINGS.md can be filled from data instead of memory. */
export class Stats {
  private readonly startedAt = new Date();
  private readonly groups = new Map<string, CounterGroup>();
  private lastEventAt: Date | undefined;
  private connectedSince: Date | undefined;

  count(group: string, key: string, amount = 1): void {
    const counters = this.groups.get(group) ?? {};
    counters[key] = (counters[key] ?? 0) + amount;
    this.groups.set(group, counters);
    this.lastEventAt = new Date();
  }

  markConnected(): void {
    this.connectedSince = new Date();
  }

  markDisconnected(): void {
    this.connectedSince = undefined;
  }

  snapshot(): Record<string, unknown> {
    const now = new Date();
    return {
      startedAt: this.startedAt.toISOString(),
      writtenAt: now.toISOString(),
      uptimeMinutes: Math.round((now.getTime() - this.startedAt.getTime()) / 60_000),
      connectedSince: this.connectedSince?.toISOString() ?? null,
      lastEventAt: this.lastEventAt?.toISOString() ?? null,
      counters: Object.fromEntries(this.groups),
    };
  }

  write(path: string): void {
    writeFileSync(path, `${JSON.stringify(this.snapshot(), null, 2)}\n`);
  }
}
