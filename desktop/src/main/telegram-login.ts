import { join } from 'node:path';
import { utilityProcess, type UtilityProcess } from 'electron';
import type { TelegramLoginState } from '../shared/types.js';

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined;
}
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** Telegram's error codes that the owner can act on, in plain words. */
function plainError(message: string): string {
  if (/API_ID_INVALID|API_ID_PUBLISHED_FLOOD/.test(message)) return 'Telegram does not accept that API ID and hash. Check them on my.telegram.org and enter them again.';
  if (/AUTH_TOKEN_EXPIRED|AUTH_TOKEN_INVALID/.test(message)) return 'The QR code expired before it was scanned. Try again and scan the new one.';
  if (/FLOOD_WAIT/.test(message)) return 'Telegram asks to wait before trying again. Try again in a few minutes.';
  return message || 'Linking stopped.';
}

/**
 * Runs the gateway's Telegram login worker (app/dist/telegram-login-worker.js): passes its QR code and password
 * prompt to the window and the typed password back. The password is held only until it is sent on.
 */
export class TelegramLogin {
  state: TelegramLoginState | null = null;
  private child: UtilityProcess | null = null;

  constructor(
    private readonly appDir: string,
    private readonly dataDir: string,
    private readonly onChange: () => void,
    /** Called once the session is saved. */
    private readonly onLinked: () => Promise<void>,
  ) {}

  start(env: NodeJS.ProcessEnv): void {
    this.cancel();
    this.state = { stage: 'starting', svg: null, hint: null, wrongPassword: false, message: null };
    const child = utilityProcess.fork(join(this.appDir, 'dist', 'telegram-login-worker.js'), [], {
      cwd: this.dataDir,
      serviceName: 'Job Gateway Telegram login',
      stdio: 'ignore',
      env,
    });
    this.child = child;
    child.on('message', (message: unknown) => {
      if (this.child !== child) return;
      const type = field(message, 'type');
      if (type === 'telegram-qr') {
        this.state = { stage: 'qr', svg: text(field(message, 'svg')), hint: null, wrongPassword: false, message: null };
      } else if (type === 'telegram-password') {
        const hint = field(message, 'hint');
        this.state = { stage: 'password', svg: null, hint: typeof hint === 'string' ? hint : null, wrongPassword: field(message, 'wrong') === true, message: null };
      } else if (type === 'telegram-linked') {
        this.state = { stage: 'linked', svg: null, hint: null, wrongPassword: false, message: `Linked as ${text(field(message, 'name'))}.` };
        void this.onLinked();
      } else if (type === 'telegram-failed') {
        this.state = { stage: 'failed', svg: null, hint: null, wrongPassword: false, message: plainError(text(field(message, 'message'))) };
      }
      this.onChange();
    });
    child.once('exit', () => {
      if (this.child !== child) return;
      this.child = null;
      if (this.state && this.state.stage !== 'linked' && this.state.stage !== 'failed') {
        this.state = { stage: 'failed', svg: null, hint: null, wrongPassword: false, message: 'Linking stopped before it finished. Try again.' };
      }
      this.onChange();
    });
    this.onChange();
  }

  sendPassword(password: string): void {
    if (!this.child || this.state?.stage !== 'password') return;
    this.child.postMessage({ type: 'telegram-password', password });
    this.state = { ...this.state, stage: 'checking' };
    this.onChange();
  }

  cancel(): void {
    const child = this.child;
    this.child = null;
    child?.kill();
    this.state = null;
    this.onChange();
  }
}
