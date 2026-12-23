import { EventEmitter } from 'node:events';

/** What subscribers of GET /api/events receive. Ids only point into the API; no message text. */
export interface GatewayEventMap {
  /** source: job_source | self for chat jobs, website for jobs an agent reported (messageId null, sourceId set if known). */
  'job.created': { jobId: string; messageId: string | null; sourceId: string | null; source: string | null; sentAt: string };
  'message.stored': { messageId: string; chatId: string; chatRole: string | null; type: string; origin: string };
  /** The owner dictated instructions; an agent can tidy them (GET /api/dictation, PUT /api/dictation/:id). */
  'dictation.requested': { dictationId: string };
  /** The owner approved a draft: the agent sends exactly that version, then marks it sent. */
  'draft.approved': { jobId: string; draftVersion: number };
  /** The owner sent a draft back with a note: the agent rewrites it and saves it again. */
  'draft.changes_requested': { jobId: string; draftVersion: number };
  /** A website source is due (or overdue) for a sweep, or the owner pressed Sweep now. */
  'source.due': { sourceId: string; name: string; state: string; everyHours: number; lastCheckedAt: string | null; reason?: string | null; route?: string | null; gatewayHelp?: boolean };
  /** The gateway read a site's jobs feed and found listings it had not seen (W1): the agent judges them. */
  'listings.new': { sourceId: string; name: string; count: number };
  /** Emails that may be employers' replies were found in the owner's inboxes: the agent reads and answers them. */
  'replies.new': { count: number };
  /** The owner offered a skill to the agent, or asked for one to be removed: explain it, ask them, then report_skill. */
  'skill.offered': { offerId: string; slug: string; action: 'install' | 'remove' };
  /** The agent reported what happened to an offer (the dashboard refreshes the skill's state). */
  'skill.reported': { offerId: string; slug: string; status: string };
  /** The Job Gateway team posted a notice to every agent: read it with list_notices, then mark_notice_read. */
  'notice.posted': { noticeId: string };
  /** The agent read a notice (the dashboard refreshes it). */
  'notice.read': { noticeId: string };
}

export type GatewayEventName = keyof GatewayEventMap;

/** In-process event bus. Emitting with no listeners is a no-op. */
export class GatewayEvents {
  private readonly emitter = new EventEmitter();

  constructor() {
    // One listener per open /api/events stream; the route caps how many can be open.
    this.emitter.setMaxListeners(50);
  }

  emit<K extends GatewayEventName>(name: K, payload: GatewayEventMap[K]): void {
    this.emitter.emit(name, payload);
  }

  on<K extends GatewayEventName>(name: K, listener: (payload: GatewayEventMap[K]) => void): () => void {
    this.emitter.on(name, listener);
    return () => {
      this.emitter.off(name, listener);
    };
  }
}
