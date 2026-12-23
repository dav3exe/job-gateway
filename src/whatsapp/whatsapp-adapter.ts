import type { ChatRef, MediaRef, MessageOrigin, NormalizedEvent } from '../schemas/normalized-event.schema.js';

/**
 * off: WhatsApp is turned off in .env (WHATSAPP_ENABLED=false).
 * paused: the owner paused reading it on the dashboard; the device stays linked and catches up on resume.
 */
export type ConnectionStatus = 'starting' | 'connecting' | 'open' | 'closed' | 'logged_out' | 'off' | 'paused';

/** Where the adapter delivers normalized data. Calls are made one at a time, in arrival order. */
export interface GatewaySink {
  onChats(chats: ChatRef[]): Promise<void>;
  onEvents(events: NormalizedEvent[], origin: MessageOrigin): Promise<void>;
  /** The linked number's own identities (phone and LID): the chat where the owner messages themselves. */
  onOwnNumber?(jids: string[]): Promise<void>;
  /** Called each time the connection opens. */
  onConnected?(): void;
}

/** The oldest message we already have in a chat; older ones are requested from before it. */
export interface HistoryAnchor {
  chatJid: string;
  waMessageId: string;
  fromMe: boolean;
  sentAt: Date;
}

/** The only boundary the rest of the app knows about. Baileys lives behind it. */
export interface WhatsappAdapter {
  start(): Promise<void>;
  /** Closes the connection. The device stays linked. */
  stop(): Promise<void>;
  /** Stops reading until resume(); the device stays linked. Status becomes "paused". */
  pause(): Promise<void>;
  /** Connects again after pause(); WhatsApp then hands over what arrived meanwhile. */
  resume(): Promise<void>;
  status(): ConnectionStatus;
  /**
   * The QR code WhatsApp wants scanned to link this device, while one is waiting (it changes every
   * 20 s or so), else null. Kept in memory only and gone once linked. Optional for test doubles.
   */
  pendingLinkCode?(): { code: string; issuedAt: Date } | null;
  /** Unlinks this device on WhatsApp's side and wipes the stored session. */
  logout(): Promise<void>;
  /**
   * Asks the phone for up to `count` messages older than the anchor. The phone must be online.
   * Results arrive later through the sink as "history" events.
   */
  requestOlderMessages(anchor: HistoryAnchor, count: number): Promise<void>;
  /** Downloads and decrypts a media file. Rejects if it is larger than maxBytes or no longer available. */
  downloadMedia(ref: MediaRef, maxBytes: number): Promise<Buffer>;
}
