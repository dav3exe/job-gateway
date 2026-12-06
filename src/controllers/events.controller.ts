import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { AppError, sendError } from '../lib/errors.js';
import type { GatewayEventMap, GatewayEventName, GatewayEvents } from '../lib/events.js';

const MAX_STREAMS = 10;
const HEARTBEAT_MS = 25_000;
const EVENT_NAMES: GatewayEventName[] = ['job.created', 'message.stored', 'dictation.requested', 'draft.approved', 'draft.changes_requested'];

/**
 * Server-sent events. There is no replay: after reconnecting, catch up with GET /api/jobs?status=new.
 */
export function createEventsController(events: GatewayEvents, logger: Logger) {
  let open = 0;

  return {
    stream: (req: Request, res: Response): void => {
      try {
        if (open >= MAX_STREAMS) throw new AppError(503, 'BUSY', 'Too many open event streams. Close one and retry.');
        open += 1;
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
          open -= 1;
        });
      } catch (error) {
        sendError(res, error, logger);
      }
    },
  };
}
