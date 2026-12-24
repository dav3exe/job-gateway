/** The channel to the desktop app, when the gateway runs inside it (Electron utilityProcess). */
interface ParentPort {
  postMessage(message: unknown): void;
  /** Messages from the app arrive as { data }. */
  on(event: 'message', listener: (event: { data: unknown }) => void): void;
}

function isParentPort(value: unknown): value is ParentPort {
  return (
    typeof value === 'object' &&
    value !== null &&
    'postMessage' in value &&
    typeof value.postMessage === 'function' &&
    'on' in value &&
    typeof value.on === 'function'
  );
}

/**
 * Electron gives a utilityProcess `process.parentPort`; plain Node has none. Messages sent here reach only the
 * desktop app's main process, never a file or the network, so they can carry what must not be logged.
 */
export function desktopPort(): ParentPort | null {
  const port: unknown = Reflect.get(process, 'parentPort');
  return isParentPort(port) ? port : null;
}

/**
 * Calls `stop` when the desktop app asks for a clean stop with { type: 'stop' }. On Windows there is no SIGTERM:
 * killing the process ends it at once, so the shutdown (closing the database and the chat apps) never runs.
 */
export function onDesktopStop(stop: () => void, port: ParentPort | null = desktopPort()): void {
  port?.on('message', ({ data }) => {
    if (typeof data === 'object' && data !== null && 'type' in data && data.type === 'stop') stop();
  });
}

/** Messages the gateway sends the desktop app. */
export type DesktopMessage =
  | { type: 'pairing-code'; code: string; origin: string; name: string; expiresAt: string }
  | { type: 'pairing-ended' }
  // From the model worker (src/model-worker.ts).
  | { type: 'models'; search: boolean; speech: boolean; searchSupported: boolean }
  | { type: 'models-progress'; step: string; doneBytes: number; totalBytes: number }
  | { type: 'models-failed'; message: string }
  // From the Telegram login worker (src/telegram-login-worker.ts).
  | { type: 'telegram-qr'; svg: string }
  | { type: 'telegram-password'; hint: string | null; wrong: boolean }
  | { type: 'telegram-linked'; name: string }
  | { type: 'telegram-failed'; message: string };
