import type { Caller } from '../middleware/api-key.js';

/** An agent counts as working while its last call (agent key) was at most this long ago. */
export const WORKING_MS = 90_000;

/**
 * Whether an agent is listening for work (the open GET /api/events streams) and whether one is working
 * right now (calls with the agent key), as the health check reports them.
 */
export interface AgentPresenceSnapshot {
  /** Open event streams, any key. A watcher (npm run agent:watch) holds one open. */
  listening: number;
  /** Of those, opened with the agent key (AGENT_API_KEY). */
  agentKey: number;
  /** When the longest-open stream connected; null when none is open. */
  since: string | null;
  /** When the last stream closed; null if none has closed since the gateway started. */
  lastLeftAt: string | null;
  /** An agent made a call (agent key) in the last WORKING_MS: it is acting on jobs, drafts or dictations now. */
  working: boolean;
  /** When an agent last made a call; null if none has since the gateway started. */
  lastActivityAt: string | null;
}

/** Counts event streams and notes agent calls in this process. Nothing is stored: a gateway restart starts from zero. */
export class AgentPresence {
  private readonly open = new Map<number, { caller: Caller; at: Date }>();
  private nextId = 0;
  private lastLeftAt: Date | null = null;
  private lastActivityAt: Date | null = null;

  /** `now` is the clock, replaceable in tests. */
  constructor(private readonly now: () => Date = () => new Date()) {}

  /** Call on each agent-key request that does work (not the event stream, not the watcher's own checks). */
  noteActivity(): void {
    this.lastActivityAt = this.now();
  }

  /** Call when a stream opens; call the returned function when it closes. */
  connect(caller: Caller): () => void {
    const id = this.nextId++;
    this.open.set(id, { caller, at: this.now() });
    return () => {
      if (this.open.delete(id)) this.lastLeftAt = this.now();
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
      working: this.lastActivityAt !== null && this.now().getTime() - this.lastActivityAt.getTime() <= WORKING_MS,
      lastActivityAt: this.lastActivityAt?.toISOString() ?? null,
    };
  }
}
