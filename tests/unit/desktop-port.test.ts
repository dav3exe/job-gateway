import { describe, expect, it, vi } from 'vitest';
import { onDesktopStop } from '../../src/lib/desktop-port.js';

/** Stands in for Electron's process.parentPort: messages from the app arrive as { data }. */
function fakePort() {
  const listeners: ((event: { data: unknown }) => void)[] = [];
  return {
    postMessage: () => undefined,
    on: (_event: 'message', listener: (event: { data: unknown }) => void) => {
      listeners.push(listener);
    },
    send: (data: unknown) => {
      for (const listener of listeners) listener({ data });
    },
  };
}

describe('onDesktopStop', () => {
  it('runs the clean shutdown when the desktop app sends { type: "stop" }, and not for other messages', () => {
    const port = fakePort();
    const stop = vi.fn();
    onDesktopStop(stop, port);

    port.send({ type: 'pairing-ended' });
    port.send('stop');
    expect(stop).not.toHaveBeenCalled();

    port.send({ type: 'stop' });
    expect(stop).toHaveBeenCalledOnce();
  });

  it('does nothing outside the desktop app, where there is no parent port', () => {
    expect(() => { onDesktopStop(() => undefined, null); }).not.toThrow();
  });
});
