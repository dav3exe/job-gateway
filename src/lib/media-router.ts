import type { MediaRef } from '../schemas/normalized-event.schema.js';
import { TELEGRAM_MEDIA_KEY } from '../telegram/normalize.js';

export interface MediaDownloader {
  downloadMedia(ref: MediaRef, maxBytes: number): Promise<Buffer>;
}

/** Sends each download to the platform the message came from. */
export function mediaRouter(whatsapp: MediaDownloader, telegram?: MediaDownloader): MediaDownloader {
  return {
    downloadMedia(ref, maxBytes) {
      if (ref.mediaKey !== TELEGRAM_MEDIA_KEY) return whatsapp.downloadMedia(ref, maxBytes);
      if (!telegram) return Promise.reject(new Error('Telegram is not enabled, so its files cannot be downloaded.'));
      return telegram.downloadMedia(ref, maxBytes);
    },
  };
}
