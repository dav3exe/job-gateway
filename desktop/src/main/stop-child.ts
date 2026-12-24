/** The parts of Electron's UtilityProcess that stopping it needs (kept small so it can be tested without Electron). */
export interface StoppableChild {
  postMessage(message: unknown): void;
  kill(): boolean;
  once(event: 'exit', listener: () => void): unknown;
}

/**
 * Asks the gateway to shut down cleanly (on Windows kill() ends it at once, skipping its own shutdown), kills it
 * if it is still running after killAfterMs, and gives up waiting after giveUpMs. A gateway too old to know the
 * message is simply killed after the wait.
 */
export function stopChild(child: StoppableChild, killAfterMs = 8_000, giveUpMs = 10_000): Promise<void> {
  return new Promise<void>((resolve) => {
    const killTimer = setTimeout(() => child.kill(), killAfterMs);
    const giveUpTimer = setTimeout(resolve, giveUpMs);
    child.once('exit', () => {
      clearTimeout(killTimer);
      clearTimeout(giveUpTimer);
      resolve();
    });
    try {
      child.postMessage({ type: 'stop' });
    } catch {
      // The channel is already gone: kill it now.
      clearTimeout(killTimer);
      child.kill();
    }
  });
}
