import { EventEmitter } from 'node:events';

/** What subscribers of GET /api/events receive. Ids only point into the API; no message text. */
export interface GatewayEventMap {
  /** source: job_source | self for chat jobs, website for jobs an agent reported (messageId null, sourceId set if known). */
  'job.created': { jobId: string; messageId: string | null; sourceId: string | null; source: string | null; sentAt: string };
  'message.stored': { messageId: string; chatId: string; chatRole: string | null; type: string; origin: string };
  /** The owner dictated instructions; an agent can tidy them (GET /api/dictation, PUT /api/dictation/:id). */
  'dictation.requested': { dictationId: string };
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
