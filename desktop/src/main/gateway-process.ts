import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { utilityProcess, type UtilityProcess } from 'electron';
import type { ActivityEntry, GatewayRun, PairingCode } from '../shared/types.js';
import { toActivity } from './activity.js';
import type { GatewayKeys, TelegramApp } from './keys.js';
import { LogFile } from './log-file.js';
import { migrate } from './migrate.js';

const MAX_ACTIVITY = 200;
const HEALTH_TIMEOUT_MS = 90_000;
/** Waits before restarting a gateway that stopped unexpectedly; once these are used up it stays stopped. */
const RESTART_WAITS_MS = [5_000, 30_000];
/** A gateway that ran this long before stopping starts over with all its restarts. */
const HEALTHY_RUN_MS = 10 * 60_000;
const LOG_MAX_BYTES = 5 * 1024 * 1024;

export interface GatewayOptions {
  /** The compiled gateway (server.js, docs, migrations). */
  appDir: string;
  /** Where its database, media and log live. */
  dataDir: string;
  port: number;
  dashboardOrigins: readonly string[];
  /** The website the owner signs in on before their agent may work. */
  accountUrl: string;
  /** Called whenever anything the window shows changes. */
  onChange: () => void;
  /** Called when the gateway stopped unexpectedly and its automatic restarts are used up. */
  onGaveUp?: () => void;
}

function isPairingMessage(value: unknown): value is { type: 'pairing-code'; code: string; origin: string; name: string; expiresAt: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'type' in value &&
    value.type === 'pairing-code' &&
    'code' in value &&
    typeof value.code === 'string' &&
    'origin' in value &&
    typeof value.origin === 'string' &&
    'name' in value &&
    typeof value.name === 'string' &&
    'expiresAt' in value &&
    typeof value.expiresAt === 'string'
  );
}

/**
 * Runs the gateway in an Electron utility process (its own Node, so a crash never takes the window with it),
 * turns its log into the activity list, and receives pairing codes over the process channel, so a code never
 * touches the log file.
 */
export class GatewayProcess {
  run: GatewayRun = 'stopped';
  runNote: string | null = null;
  startedAt: Date | null = null;
  pairing: PairingCode | null = null;
  readonly activity: ActivityEntry[] = [];
  private child: UtilityProcess | null = null;
  private stopping = false;
  private restarts = 0;
  private restartTimer: NodeJS.Timeout | null = null;
  /** gateway.log, written without blocking the window; set aside as gateway.log.1 past LOG_MAX_BYTES. */
  private readonly log: LogFile;

  constructor(private readonly options: GatewayOptions) {
    this.log = new LogFile(join(options.dataDir, 'gateway.log'), LOG_MAX_BYTES);
  }

  get url(): string {
    return `http://127.0.0.1:${String(this.options.port)}`;
  }

  note(level: ActivityEntry['level'], text: string): void {
    this.activity.unshift({ at: new Date().toISOString(), level, text });
    this.activity.length = Math.min(this.activity.length, MAX_ACTIVITY);
    this.options.onChange();
  }

  /** The gateway's settings, also used by the Telegram login worker (same database and encryption key). */
  env(keys: GatewayKeys, telegram: TelegramApp | null): NodeJS.ProcessEnv {
    return {
      ...process.env,
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      PORT: String(this.options.port),
      DATABASE_URL: 'file:./data/gateway.db',
      MEDIA_DIR: 'data/media',
      API_KEY: keys.apiKey,
      AGENT_API_KEY: keys.agentApiKey,
      AUTH_ENCRYPTION_KEY: keys.encryptionKey,
      DASHBOARD_ORIGINS: this.options.dashboardOrigins.join(','),
      ACCOUNT_LINK_URL: this.options.accountUrl,
      NOTICES_URL: this.options.accountUrl,
      LOG_FORMAT: 'json',
      // Telegram is on once the owner has given its API ID and hash; it reads nothing until linked.
      TELEGRAM_ENABLED: telegram ? 'true' : 'false',
      ...(telegram ? { TELEGRAM_API_ID: String(telegram.apiId), TELEGRAM_API_HASH: telegram.apiHash } : {}),
    };
  }

  /** automatic: a restart after an unexpected stop; any other start gives it its restarts back. */
  async start(keys: GatewayKeys, telegram: TelegramApp | null = null, automatic = false): Promise<void> {
    if (this.child) return;
    this.cancelRestart();
    if (!automatic) this.restarts = 0;
    const { appDir, dataDir } = this.options;
    this.run = 'starting';
    this.runNote = null;
    this.stopping = false;
    this.options.onChange();
    try {
      mkdirSync(join(dataDir, 'data'), { recursive: true });
      const migrated = migrate(join(dataDir, 'data', 'gateway.db'), join(appDir, 'migrations'));
      if (migrated.appliedNow > 0) this.note('info', `Database updated (${String(migrated.appliedNow)} changes)`);
    } catch (error) {
      this.fail(`The database could not be prepared: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }

    const child = utilityProcess.fork(join(appDir, 'dist', 'server.js'), [], {
      cwd: dataDir,
      serviceName: 'Job Gateway',
      stdio: 'pipe',
      env: this.env(keys, telegram),
    });
    this.child = child;
    let partial = '';
    const read = (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      this.log.write(text);
      const lines = (partial + text).split('\n');
      partial = lines.pop() ?? '';
      for (const line of lines) {
        const entry = toActivity(line);
        if (entry) {
          this.activity.unshift(entry);
          if (this.activity.length > MAX_ACTIVITY) this.activity.length = MAX_ACTIVITY;
        }
      }
      this.options.onChange();
    };
    child.stdout?.on('data', read);
    child.stderr?.on('data', read);
    child.on('message', (message: unknown) => {
      if (isPairingMessage(message)) {
        const { code, origin, name, expiresAt } = message;
        this.pairing = { code, origin, name, expiresAt };
      } else if (typeof message === 'object' && message !== null && 'type' in message && message.type === 'pairing-ended') {
        this.pairing = null;
      }
      this.options.onChange();
    });
    child.on('exit', (code) => {
      const ranHealthy = this.startedAt !== null && Date.now() - this.startedAt.getTime() >= HEALTHY_RUN_MS;
      this.child = null;
      this.pairing = null;
      this.startedAt = null;
      if (this.stopping) {
        this.run = 'stopped';
        this.note('info', 'Gateway stopped');
      } else if (code === 3) {
        // The gateway is asking for the owner, so starting it again would only stop again.
        this.fail('The gateway stopped because it needs you (for example WhatsApp was unlinked). See the activity below.');
      } else {
        if (ranHealthy) this.restarts = 0;
        const wait = RESTART_WAITS_MS[this.restarts];
        if (wait === undefined) {
          this.fail(`The gateway stopped unexpectedly (exit code ${String(code)}). See the activity below, then start it again.`);
          this.options.onGaveUp?.();
        } else {
          this.restarts += 1;
          this.fail(`The gateway stopped unexpectedly (exit code ${String(code)}). It will start again in ${String(wait / 1000)} seconds.`);
          this.restartTimer = setTimeout(() => {
            this.restartTimer = null;
            void this.start(keys, telegram, true);
          }, wait);
        }
      }
    });

    if (await this.waitUntilHealthy(keys)) {
      this.run = 'running';
      this.startedAt = new Date();
      this.options.onChange();
    }
  }

  async stop(): Promise<void> {
    this.cancelRestart();
    const child = this.child;
    if (child) {
      this.stopping = true;
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 10_000);
        child.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
        child.kill();
      });
    }
    // Also after a gateway that stopped by itself, so quitting the app always closes the log.
    await this.log.close();
  }

  /** The gateway answers /api/health, or it failed. */
  private async waitUntilHealthy(keys: GatewayKeys): Promise<boolean> {
    const started = Date.now();
    while (Date.now() - started < HEALTH_TIMEOUT_MS) {
      if (!this.child) return false;
      try {
        const response = await fetch(`${this.url}/api/health`, {
          headers: { Authorization: `Bearer ${keys.apiKey}` },
          signal: AbortSignal.timeout(3_000),
        });
        if (response.ok) return true;
      } catch {
        // Not listening yet.
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    if (this.child) {
      this.fail(`The gateway did not answer within ${String(HEALTH_TIMEOUT_MS / 1000)} s. Another program may be using port ${String(this.options.port)}.`);
      await this.stop();
      this.run = 'failed';
    }
    return false;
  }

  private cancelRestart(): void {
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = null;
  }

  private fail(note: string): void {
    this.run = 'failed';
    this.runNote = note;
    this.note('error', note);
  }
}
