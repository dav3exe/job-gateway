import { createHash, timingSafeEqual } from 'node:crypto';
import type { RequestHandler, Response } from 'express';

/** Who is calling, decided by which key they used: the owner (dashboard, scripts) or an agent. */
export type Caller = 'owner' | 'agent';

const digest = (value: string): Buffer => createHash('sha256').update(value).digest();

/**
 * Requires `Authorization: Bearer <key>` on every request, where the key is API_KEY (owner), AGENT_API_KEY
 * (agent) or the secret of a browser paired for the hosted dashboard, which acts for the owner. Keys are
 * compared as SHA-256 digests in constant time, so neither a key's length nor its content leaks through
 * timing. A paired browser's secret is looked up on every request, so removing the browser stops it at once.
 * The caller is stored on res.locals for later checks and records, with res.locals.deviceId for a browser.
 */
export function requireApiKey(keys: { owner: string; agent?: string | undefined }, devices?: { deviceFor(secret: string): Promise<string | null> }): RequestHandler {
  const owner = digest(keys.owner);
  const agent = keys.agent ? digest(keys.agent) : null;
  const reject = (res: Response) => {
    res.status(401).json({ message: 'Missing or invalid API key.', code: 'UNAUTHORIZED' });
  };
  return (req, res, next) => {
    const header = req.get('authorization') ?? '';
    const provided = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';
    if (provided.length === 0) {
      reject(res);
      return;
    }
    const actual = digest(provided);
    // Both comparisons always run, so timing does not reveal which key matched.
    const isOwner = timingSafeEqual(actual, owner);
    const isAgent = agent !== null && timingSafeEqual(actual, agent);
    if (isOwner || isAgent) {
      res.locals.caller = isOwner ? 'owner' : 'agent';
      next();
      return;
    }
    if (!devices) {
      reject(res);
      return;
    }
    devices.deviceFor(provided).then(
      (deviceId) => {
        if (deviceId === null) {
          reject(res);
          return;
        }
        res.locals.caller = 'owner';
        res.locals.deviceId = deviceId;
        next();
      },
      (error: unknown) => {
        next(error);
      },
    );
  };
}

export function callerOf(res: Response): Caller {
  return res.locals.caller === 'owner' ? 'owner' : 'agent';
}

/** For changes only the owner may make (unlinking, deleting, choosing what is monitored). */
export const ownerOnly: RequestHandler = (_req, res, next) => {
  if (callerOf(res) !== 'owner') {
    res.status(403).json({ message: 'Only the owner key can do this.', code: 'FORBIDDEN' });
    return;
  }
  next();
};
