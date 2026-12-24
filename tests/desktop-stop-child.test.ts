import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// The desktop app's own file (CommonJS, its own tsconfig), loaded at run time like desktop-versions.test.ts.
const desktopModule = '../desktop/src/main/stop-child.ts';
const { stopChild } = (await import(desktopModule)) as {
  stopChild: (child: FakeChild, killAfterMs?: number, giveUpMs?: number) => Promise<void>;
};

/** Stands in for Electron's UtilityProcess: records what it was told, exits when the test says. */
class FakeChild extends EventEmitter {
  readonly calls: string[] = [];
  constructor(private readonly exitsOn: 'stop' | 'kill' | 'never') {
    super();
  }
  postMessage(message: unknown): void {
    this.calls.push(`message ${JSON.stringify(message)}`);
    if (this.exitsOn === 'stop') setTimeout(() => this.emit('exit', 0), 500);
  }
  kill(): boolean {
    this.calls.push('kill');
    if (this.exitsOn !== 'never') setTimeout(() => this.emit('exit', null), 10);
    return true;
  }
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('stopping the desktop gateway', () => {
  it('asks it to stop and never kills a gateway that stops by itself', async () => {
    const child = new FakeChild('stop');
    const stopped = stopChild(child);
    await vi.advanceTimersByTimeAsync(600);
    await stopped;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(child.calls).toEqual(['message {"type":"stop"}']);
  });

  it('kills a gateway that ignores the message, only after 8 seconds', async () => {
    const child = new FakeChild('kill');
    const stopped = stopChild(child);
    await vi.advanceTimersByTimeAsync(7_900);
    expect(child.calls).toEqual(['message {"type":"stop"}']);
    await vi.advanceTimersByTimeAsync(200);
    expect(child.calls).toEqual(['message {"type":"stop"}', 'kill']);
    await stopped;
  });

  it('stops waiting after 10 seconds when nothing ends it', async () => {
    const child = new FakeChild('never');
    let done = false;
    void stopChild(child).then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(9_900);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(done).toBe(true);
  });
});
