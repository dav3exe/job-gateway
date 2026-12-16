import { app, Notification, shell } from 'electron';
import { NsisUpdater, type ProgressInfo, type UpdateInfo } from 'electron-updater';
import type { UpdateState } from '../shared/types.js';

/** Newer versions come from the repository's published GitHub Releases (drafts are never seen). */
const RELEASES_API = 'https://api.github.com/repos/dav3exe/job-gateway/releases/latest';
const RELEASES_PAGE = 'https://github.com/dav3exe/job-gateway/releases/latest';
const RELEASES_DOWNLOAD = 'https://github.com/dav3exe/job-gateway/releases/latest/download';
const FIRST_CHECK_MS = 60_000;
const EVERY_MS = 6 * 60 * 60_000;

/**
 * For a test against a local update server only: JOB_GATEWAY_UPDATE_URL points the Windows updater at a folder
 * holding latest.yml and the installer. Anything but this computer is ignored.
 */
function testFeedUrl(): string | null {
  const url = process.env.JOB_GATEWAY_UPDATE_URL;
  if (!url) return null;
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === 'http:' && (hostname === '127.0.0.1' || hostname === 'localhost') ? url : null;
  } catch {
    return null;
  }
}

/** "0.2.1" > "0.2.0": plain x.y.z versions, which is all the releases use. */
export function isNewer(candidate: string, current: string): boolean {
  const parse = (version: string) => version.split('.').map((part) => Number.parseInt(part, 10) || 0);
  const [a, b] = [parse(candidate), parse(current)];
  for (let i = 0; i < 3; i += 1) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  }
  return false;
}

/** The version a release tag names: "desktop-v0.2.1" is 0.2.1; any other tag is not an app release. */
export function versionOfTag(tag: unknown): string | null {
  const match = typeof tag === 'string' ? /^desktop-v(\d+\.\d+\.\d+)$/.exec(tag) : null;
  return match?.[1] ?? null;
}

interface UpdaterEvents {
  onChange: () => void;
  note: (level: 'info' | 'error', text: string) => void;
}

/**
 * Keeps the app up to date.
 * - Windows: electron-updater downloads a newer version in the background (checked against the SHA-512 in the
 *   release's latest.yml) and installs it when the app quits, or at once with Restart to update.
 * - Mac: an unsigned app cannot replace itself, so it only finds a newer version and opens its download for the
 *   person to install over the old one.
 * Only the installed app updates; run from the project folder it says so and does nothing.
 */
export class Updater {
  private current: UpdateState;
  private timer: NodeJS.Timeout | null = null;
  private notified: string | null = null;
  /** Set by Restart to update, so the app opens again on the new version. */
  private restartAfter = false;
  /** The Windows updater; none on other systems or outside the installed app. */
  private readonly nsis: NsisUpdater | null = null;

  constructor(private readonly events: UpdaterEvents) {
    const mode: UpdateState['mode'] = !app.isPackaged ? 'off' : process.platform === 'win32' ? 'install' : process.platform === 'darwin' ? 'download' : 'off';
    this.current = { mode, version: app.getVersion(), stage: 'idle', newVersion: null, percent: null, message: null, checkedAt: null };
    if (mode !== 'install') return;

    const autoUpdater = new NsisUpdater();
    this.nsis = autoUpdater;
    autoUpdater.autoDownload = true;
    // The quit is ours (will-quit stops the gateway first, then calls installOnQuit), so the updater's own
    // hook stays off: it listens for an event app.exit() never sends.
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.allowDowngrade = false;
    autoUpdater.logger = null;
    const feed = testFeedUrl();
    if (feed) autoUpdater.setFeedURL({ provider: 'generic', url: feed });

    autoUpdater.on('checking-for-update', () => {
      this.set({ stage: 'checking', message: null });
    });
    autoUpdater.on('update-not-available', () => {
      this.set({ stage: 'up-to-date', checkedAt: new Date().toISOString() });
    });
    autoUpdater.on('update-available', (info: UpdateInfo) => {
      this.set({ stage: 'downloading', newVersion: info.version, percent: 0, checkedAt: new Date().toISOString() });
    });
    autoUpdater.on('download-progress', (progress: ProgressInfo) => {
      this.set({ stage: 'downloading', percent: Math.floor(progress.percent) });
    });
    autoUpdater.on('update-downloaded', (info: UpdateInfo) => {
      this.set({ stage: 'ready', newVersion: info.version, percent: null });
      this.events.note('info', `Version ${info.version} downloaded; it installs when you quit`);
      this.notify(info.version, `Version ${info.version} is ready. It installs when you quit Job Gateway, or restart it now from the window.`);
    });
    autoUpdater.on('error', (error: Error) => {
      // A download already finished stays ready; only the check or download that failed is reported.
      if (this.current.stage === 'ready') return;
      // Nothing published on GitHub yet: there is no newer version, as on a Mac (checkMac).
      if (NOTHING_PUBLISHED.test(error.message)) {
        this.set({ stage: 'up-to-date', newVersion: null, message: null, checkedAt: new Date().toISOString() });
        return;
      }
      this.set({ stage: 'error', message: plainError(error) });
    });
  }

  get state(): UpdateState {
    return this.current;
  }

  /** Whether a downloaded version waits to be installed (Windows). */
  get readyToInstall(): boolean {
    return this.current.mode === 'install' && this.current.stage === 'ready';
  }

  start(): void {
    if (this.current.mode === 'off' || this.timer) return;
    const first = setTimeout(() => void this.check(), FIRST_CHECK_MS);
    first.unref();
    this.timer = setInterval(() => void this.check(), EVERY_MS);
    this.timer.unref();
  }

  async check(): Promise<void> {
    if (this.current.mode === 'off' || this.current.stage === 'checking' || this.current.stage === 'downloading' || this.current.stage === 'ready') return;
    if (this.current.mode === 'install') {
      try {
        await this.nsis?.checkForUpdates();
      } catch (error) {
        // Also reported through the 'error' event; this keeps the promise from going unhandled.
        if (this.current.stage !== 'error' && this.current.stage !== 'up-to-date') this.set({ stage: 'error', message: plainError(error) });
      }
      return;
    }
    await this.checkMac();
  }

  /**
   * Mac: finds the newest published release and compares its version with this one. GitHub's API allows only
   * 60 unsigned requests an hour per internet address, which a shared network can use up, so when it refuses
   * the releases page's own redirect (no such limit) names the newest tag instead.
   */
  private async checkMac(): Promise<void> {
    this.set({ stage: 'checking', message: null });
    try {
      let tag: unknown;
      try {
        tag = await latestTagFromApi();
      } catch (apiError) {
        tag = await latestTagFromPage().catch(() => {
          throw apiError;
        });
      }
      const checkedAt = new Date().toISOString();
      const version = tag === null ? null : versionOfTag(tag);
      if (version && isNewer(version, this.current.version)) {
        this.set({ stage: 'available', newVersion: version, checkedAt });
        this.notify(version, `Version ${version} is available. Open Job Gateway to download it.`);
      } else {
        this.set({ stage: 'up-to-date', newVersion: null, checkedAt });
      }
    } catch (error) {
      this.set({ stage: 'error', message: plainError(error) });
    }
  }

  /** Mac: opens the newer version's download, for this Mac's chip, in the browser. */
  async openDownload(): Promise<void> {
    if (this.current.mode !== 'download' || this.current.stage !== 'available') return;
    const file = process.arch === 'arm64' ? 'Job-Gateway-mac-arm64.dmg' : 'Job-Gateway-mac-x64.dmg';
    await shell.openExternal(`${RELEASES_DOWNLOAD}/${file}`);
  }

  /** Windows: Restart to update. The quit stops the gateway, then installOnQuit runs the installer. */
  restartToUpdate(): void {
    if (!this.readyToInstall) return;
    this.restartAfter = true;
    app.quit();
  }

  /**
   * Called by will-quit once the gateway has stopped. Starts the downloaded installer (silently; it replaces the
   * app once this process has gone) and reports whether it did.
   */
  installOnQuit(): boolean {
    if (!this.readyToInstall) return false;
    try {
      return this.nsis?.install(true, this.restartAfter) ?? false;
    } catch {
      return false;
    }
  }

  private notify(version: string, body: string): void {
    if (this.notified === version || !Notification.isSupported()) return;
    this.notified = version;
    new Notification({ title: 'Job Gateway update', body }).show();
  }

  private set(next: Partial<UpdateState>): void {
    this.current = { ...this.current, ...next };
    this.events.onChange();
  }
}

/** The newest release's tag from GitHub's API; null when nothing is published yet (a 404). */
async function latestTagFromApi(): Promise<unknown> {
  const response = await fetch(RELEASES_API, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Job-Gateway-desktop' }, signal: AbortSignal.timeout(20_000) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`GitHub answered ${String(response.status)}`);
  return ((await response.json()) as { tag_name?: unknown }).tag_name;
}

/** The same from the releases page: /releases/latest redirects to /releases/tag/<tag>. */
async function latestTagFromPage(): Promise<unknown> {
  const response = await fetch(RELEASES_PAGE, { redirect: 'manual', headers: { 'User-Agent': 'Job-Gateway-desktop' }, signal: AbortSignal.timeout(20_000) });
  if (response.status === 404) return null;
  const location = response.headers.get('location') ?? '';
  const match = /\/releases\/tag\/([^/?#]+)$/.exec(location);
  if (!match?.[1]) throw new Error(`GitHub answered ${String(response.status)}`);
  return decodeURIComponent(match[1]);
}

/** The updater's errors carry stacks and URLs; the window gets one plain sentence. */
const NOTHING_PUBLISHED = /No published versions|ERR_UPDATER_NO_PUBLISHED_VERSIONS/;

function plainError(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  if (/ENOTFOUND|ENETUNREACH|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|net::ERR_|timed out|aborted/i.test(text)) return 'Could not reach GitHub. Check the internet connection; it tries again later.';
  if (/sha512|checksum/i.test(text)) return 'The download did not match its checksum, so it was not used. It tries again later.';
  if (/ERR_UPDATER_LATEST_VERSION_NOT_FOUND|ERR_UPDATER_CHANNEL_FILE_NOT_FOUND/.test(text)) return 'The newest release on GitHub has no Windows update file. It tries again later.';
  const status = /GitHub answered (\d{3})/.exec(text)?.[1];
  if (status === '403' || status === '429') return 'GitHub is limiting update checks from this network. It tries again later.';
  if (status) return `GitHub answered ${status} to the update check. It tries again later.`;
  return 'The update check failed. It tries again later.';
}
