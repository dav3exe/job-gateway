import type { MediaRef } from '../schemas/normalized-event.schema.js';
import type { ConnectionStatus, WhatsappAdapter } from './whatsapp-adapter.js';

/**
 * Stands in for WhatsApp when WHATSAPP_ENABLED=false: nothing connects, no QR code is shown, and the
 * gateway runs on Telegram, alert emails and job sites alone. Messages already stored stay readable.
 */
export class DisabledWhatsappAdapter implements WhatsappAdapter {
  start(): Promise<void> {
    return Promise.resolve();
  }

  stop(): Promise<void> {
    return Promise.resolve();
  }

  status(): ConnectionStatus {
    return 'off';
  }

  pendingLinkCode(): null {
    return null;
  }

  pause(): Promise<void> {
    return Promise.reject(new Error('WhatsApp is off (WHATSAPP_ENABLED=false).'));
  }

  resume(): Promise<void> {
    return Promise.reject(new Error('WhatsApp is off (WHATSAPP_ENABLED=false).'));
  }

  logout(): Promise<void> {
    return Promise.reject(new Error('WhatsApp is off (WHATSAPP_ENABLED=false).'));
  }

  requestOlderMessages(): Promise<void> {
    return Promise.reject(new Error('WhatsApp is off (WHATSAPP_ENABLED=false).'));
  }

  downloadMedia(_ref: MediaRef, _maxBytes: number): Promise<Buffer> {
    return Promise.reject(new Error('WhatsApp is off (WHATSAPP_ENABLED=false), so its files cannot be downloaded.'));
  }

  /** No picture while WhatsApp is off; the one already saved is kept. */
  fetchChatPicture(): Promise<Buffer | null> {
    return Promise.reject(new Error('WhatsApp is off (WHATSAPP_ENABLED=false).'));
  }
}
