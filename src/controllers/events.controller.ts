import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { AppError, sendError } from '../lib/errors.js';
import type { AgentPresence } from '../lib/agent-presence.js';
import type { GatewayEventMap, GatewayEventName, GatewayEvents } from '../lib/events.js';
import { callerOf } from '../middleware/api-key.js';

/** Per kind of caller, so many dashboard tabs (owner key or a paired browser) never crowd out an agent's watcher. */
const MAX_STREAMS = 10;
const HEARTBEAT_MS = 25_000;
const EVENT_NAMES: GatewayEventName[] = ['job.created', 'message.stored', 'dictation.requested', 'draft.approved', 'draft.changes_requested', 'source.due', 'listings.new', 'replies.new', 'skill.offered', 'skill.reported', 'notice.posted', 'notice.read'];

/**
 * Server-sent events. There is no replay: after reconnecting, catch up with GET /api/jobs?status=new.
 */
export function createEventsController(events: GatewayEvents, logger: Logger, presence?: AgentPresence) {
  const open = { owner: 0, agent: 0 };

  return {
    stream: (req: Request, res: Response): void => {
      try {
        const caller = callerOf(res);
        if (open[caller] >= MAX_STREAMS) throw new AppError(503, 'BUSY', 'Too many open event streams. Close one and retry.');
        open[caller] += 1;
        // Counted for the health check, so the dashboard can show whether an agent is listening. A paired
        // browser (the dashboard refreshing itself) is not an agent, so its stream is left out of the count.
        const leave = typeof res.locals.deviceId === 'string' ? undefined : presence?.connect(caller);
        res.status(200).set({
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-store',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        });
        res.flushHeaders();
        res.write('retry: 5000\n\n');

        const send = <K extends GatewayEventName>(name: K, payload: GatewayEventMap[K]) => {
          res.write(`event: ${name}\ndata: ${JSON.stringify(payload)}\n\n`);
        };
        const unsubscribe = EVENT_NAMES.map((name) => events.on(name, (payload) => { send(name, payload); }));
        const heartbeat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_MS);

        req.on('close', () => {
          clearInterval(heartbeat);
          for (const off of unsubscribe) off();
          open[caller] -= 1;
          leave?.();
        });
      } catch (error) {
        sendError(res, error, logger);
      }
    },
  };
}
