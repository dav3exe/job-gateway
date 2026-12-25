/** What the window shows, put together by the main process. The window never sees a key. */

export type GatewayRun = 'starting' | 'running' | 'stopped' | 'failed';

export interface ActivityEntry {
  at: string;
  /** info: normal work; warn: something to look at; error: something failed. */
  level: 'info' | 'warn' | 'error';
  text: string;
}

export interface AppConnection {
  /** open | connecting | closed | paused | off | logged_out | ... as the gateway reports it. */
  status: string;
  pausedAt: string | null;
  watching: number;
  /** WhatsApp only: a QR code is waiting to be scanned from the phone. */
  linkWaiting: boolean;
}

export interface WatchedChat {
  id: string;
  name: string;
  platform: string;
  role: string | null;
}

export interface JobSite {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
}

export interface AlertInbox {
  id: string;
  label: string;
  enabled: boolean;
  failing: boolean;
}

export interface PairedBrowser {
  id: string;
  name: string;
  origin: string;
  createdAt: string;
  lastUsedAt: string | null;
}

/** Whether the owner signed in on the website, which the agent waits for (M1-A). */
export interface AccountState {
  /** The agent may work: signed in, or this gateway needs no account. */
  agentAllowed: boolean;
  reason: 'linked' | 'never' | 'expired' | 'removed';
}

export interface PairingCode {
  code: string;
  origin: string;
  name: string;
  expiresAt: string;
}

/** The local models for voice notes and search by meaning, kept in the data folder. */
export interface ModelsState {
  /** null until the first check has run. searchSupported is false where search by meaning cannot run (Intel Macs). */
  present: { search: boolean; speech: boolean; searchSupported: boolean } | null;
  downloading: { step: string; doneBytes: number; totalBytes: number } | null;
  error: string | null;
}

/** Linking Telegram from the window. */
export interface TelegramLoginState {
  stage: 'starting' | 'qr' | 'password' | 'checking' | 'linked' | 'failed';
  /** The QR code to scan, as SVG made by the gateway. */
  svg: string | null;
  /** The owner's own password hint, from Telegram. */
  hint: string | null;
  wrongPassword: boolean;
  message: string | null;
}

/**
 * Updates of the app itself. `install`: Windows downloads and installs a newer version. `download`: a Mac finds
 * one and opens its download (an unsigned app cannot replace itself). `off`: not the installed app, or no updates
 * for this system.
 */
export interface UpdateState {
  mode: 'install' | 'download' | 'off';
  /** This app's version. */
  version: string;
  stage: 'idle' | 'checking' | 'up-to-date' | 'downloading' | 'ready' | 'available' | 'error';
  newVersion: string | null;
  /** Download progress, 0 to 100, while downloading. */
  percent: number | null;
  /** Why the last check failed, in plain words. */
  message: string | null;
  checkedAt: string | null;
}

/** What the app can tell the owner about with a notification. */
export interface NoticeKinds {
  drafts: boolean;
  answers: boolean;
  signIn: boolean;
  connections: boolean;
  newJobs: boolean;
}
export interface NotificationsState {
  /** False where this system shows none. */
  supported: boolean;
  on: boolean;
  kinds: NoticeKinds;
}
export interface NotificationChange {
  on?: boolean;
  kinds?: Partial<NoticeKinds>;
}

/** The copy of website jobs the gateway keeps in the owner's account, which a phone reads. */
export interface WebsiteCopy {
  state: 'off' | 'removed' | 'starting' | 'on';
  syncedAt: string | null;
  /** Why the last sync did not work; null when it did. */
  problem: string | null;
}
export interface PanelState {
  run: GatewayRun;
  /** Why it stopped or failed, in plain words. */
  runNote: string | null;
  port: number;
  dataDir: string;
  startedAt: string | null;
  startAtLogin: boolean;
  /** Filled while the gateway answers; null while it is stopped or starting. */
  live: {
    whatsapp: AppConnection;
    telegram: AppConnection;
    emailAlerts: { enabled: boolean; inboxes: number; failing: number };
    lastMessageReceivedAt: string | null;
    agentListening: boolean;
    chats: WatchedChat[];
    sites: JobSite[];
    inboxes: AlertInbox[];
    browsers: PairedBrowser[];
    account: AccountState;
    /** Null when this gateway cannot keep one. */
    websiteCopy: WebsiteCopy | null;
  } | null;
  pairing: PairingCode | null;
  models: ModelsState;
  telegram: { appSaved: boolean; login: TelegramLoginState | null };
  activity: ActivityEntry[];
  update: UpdateState;
  notifications: NotificationsState;
  /** Mac: the app runs from a place that will not last (not Applications); null otherwise. */
  installWarning: string | null;
}

/** The QR code to link WhatsApp, as SVG made by this computer's gateway, or null when none is waiting. */
export interface LinkCode {
  status: string;
  svg: string | null;
}

export type ChatApp = 'whatsapp' | 'telegram';

/** What the window can ask the main process to do (preload exposes exactly these). */
export interface PanelApi {
  state(): Promise<PanelState>;
  onChange(listener: () => void): void;
  start(): Promise<void>;
  stop(): Promise<void>;
  quit(): Promise<void>;
  setPaused(app: ChatApp, paused: boolean): Promise<{ ok: boolean; message: string }>;
  linkCode(): Promise<LinkCode>;
  removeBrowser(id: string): Promise<{ ok: boolean; message: string }>;
  setStartAtLogin(on: boolean): Promise<void>;
  setNotifications(change: NotificationChange): Promise<void>;
  /** Shows an example now, whatever is switched on. */
  testNotification(): Promise<void>;
  openDataFolder(): Promise<void>;
  /** Puts the full instructions for the owner's AI agent, with the agent key, on the clipboard, once the owner has signed in. */
  copyAgentInstructions(): Promise<{ ok: boolean; message: string }>;
  /** Opens the website in the owner's browser, to sign in. */
  openWebsite(): Promise<void>;
  copyPairingCode(): Promise<void>;
  /** Picks a gateway project folder and brings in its data and keys; message is empty when cancelled. */
  importGateway(): Promise<{ ok: boolean; message: string }>;
  deleteAllData(): Promise<{ deleted: boolean }>;
  downloadModels(): Promise<void>;
  saveTelegramApp(apiId: string, apiHash: string): Promise<{ ok: boolean; message: string }>;
  startTelegramLogin(): Promise<void>;
  sendTelegramPassword(password: string): Promise<void>;
  cancelTelegramLogin(): Promise<void>;
  forgetTelegramApp(): Promise<void>;
  checkForUpdates(): Promise<void>;
  /** Windows: quits, installs the downloaded version and opens it. */
  restartToUpdate(): Promise<void>;
  /** Mac: opens the newer version's download in the browser. */
  openUpdateDownload(): Promise<void>;
}

/** GET /api/attention (AttentionDto in src/services/attention.service.ts; tests/desktop-attention-shape.test.ts checks they match). */
export interface Attention {
  drafts: { jobId: string; version: number; title: string; company: string | null; onWebsite: boolean }[];
  answers: { id: string; jobId: string; outcome: 'interview' | 'offer'; title: string; company: string | null }[];
  sites: { id: string; name: string }[];
  newJobs: number;
  browserTells: boolean;
}
