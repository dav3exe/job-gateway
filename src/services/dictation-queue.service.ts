import { randomUUID } from 'node:crypto';
import type { GatewayEvents } from '../lib/events.js';

/** A dictation nobody tidied in this time is dropped; the owner already has the raw text in the box. */
const EXPIRES_MS = 15 * 60_000;
/** More than this many waiting at once is a stuck agent or a runaway page. */
const MAX_WAITING = 20;

export type DictationStatus = 'pending' | 'done';

export interface Dictation {
  id: string;
  /** The raw speech-to-text transcript. */
  text: string;
  /** What the instructions are about ("C4", "Telegram"), so the agent knows the context. */
  subject: string | null;
  status: DictationStatus;
  /** The agent's tidied text, once done. */
  tidiedText: string | null;
  createdAt: string;
}

/**
 * Dictated text waiting for the owner's AI agent to tidy it (misheard words, punctuation). Kept in
 * memory only: dictations are short-lived and are never written to the database.
 */
export class DictationQueueService {
  private readonly items = new Map<string, Dictation & { expiresAt: number }>();

  constructor(private readonly events: GatewayEvents) {}

  /** Returns null when too many are already waiting. */
  add(text: string, subject: string | undefined): Dictation | null {
    this.prune();
    if (this.pending().length >= MAX_WAITING) return null;
    const item = {
      id: randomUUID(),
      text,
      subject: subject ?? null,
      status: 'pending' as const,
      tidiedText: null,
      createdAt: new Date().toISOString(),
      expiresAt: Date.now() + EXPIRES_MS,
    };
    this.items.set(item.id, item);
    this.events.emit('dictation.requested', { dictationId: item.id });
    return this.view(item);
  }

  get(id: string): Dictation | null {
    this.prune();
    const item = this.items.get(id);
    return item ? this.view(item) : null;
  }

  /** Oldest first, so the agent works through them in the order they were spoken. */
  pending(): Dictation[] {
    this.prune();
    return [...this.items.values()].filter((item) => item.status === 'pending').map((item) => this.view(item));
  }

  /** The agent's tidied text. Returns null when the dictation is gone (expired or never existed). */
  complete(id: string, tidiedText: string): Dictation | null {
    this.prune();
    const item = this.items.get(id);
    if (!item) return null;
    item.status = 'done';
    item.tidiedText = tidiedText;
    return this.view(item);
  }

  private prune(): void {
    const now = Date.now();
    for (const [id, item] of this.items) if (item.expiresAt <= now) this.items.delete(id);
  }

  private view({ expiresAt: _expiresAt, ...item }: Dictation & { expiresAt: number }): Dictation {
    return { ...item };
  }
}
