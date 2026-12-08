import type { Caller } from '../middleware/api-key.js';

/** Whether an agent is listening for work: the open GET /api/events streams, as the health check reports them. */
export interface AgentPresenceSnapshot {
  /** Open event streams, any key. A watcher (npm run agent:watch) holds one open. */
  listening: number;
  /** Of those, opened with the agent key (AGENT_API_KEY). */
  agentKey: number;
  /** When the longest-open stream connected; null when none is open. */
  since: string | null;
  /** When the last stream closed; null if none has closed since the gateway started. */
  lastLeftAt: string | null;
}

/** Counts event streams in this process. Nothing is stored: a gateway restart starts from zero. */
export class AgentPresence {
  private readonly open = new Map<number, { caller: Caller; at: Date }>();
  private nextId = 0;
  private lastLeftAt: Date | null = null;

  /** Call when a stream opens; call the returned function when it closes. */
  connect(caller: Caller): () => void {
    const id = this.nextId++;
    this.open.set(id, { caller, at: new Date() });
    return () => {
      if (this.open.delete(id)) this.lastLeftAt = new Date();
    };
  }

  snapshot(): AgentPresenceSnapshot {
    const streams = [...this.open.values()];
    const oldest = streams.reduce<Date | null>((min, stream) => (!min || stream.at < min ? stream.at : min), null);
    return {
      listening: streams.length,
      agentKey: streams.filter((stream) => stream.caller === 'agent').length,
      since: oldest?.toISOString() ?? null,
      lastLeftAt: this.lastLeftAt?.toISOString() ?? null,
    };
  }
}
