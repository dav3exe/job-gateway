import { createHash, timingSafeEqual } from 'node:crypto';
import type { RequestHandler, Response } from 'express';

/** Who is calling, decided by which key they used: the owner (dashboard, scripts) or an agent. */
export type Caller = 'owner' | 'agent';

const digest = (value: string): Buffer => createHash('sha256').update(value).digest();

/**
 * Requires `Authorization: Bearer <key>` on every request, where the key is API_KEY (owner) or
 * AGENT_API_KEY (agent). Compares SHA-256 digests in constant time, so neither a key's length nor
 * its content leaks through timing. The caller is stored on res.locals for later checks and records.
 */
export function requireApiKey(keys: { owner: string; agent?: string | undefined }): RequestHandler {
  const owner = digest(keys.owner);
  const agent = keys.agent ? digest(keys.agent) : null;
  return (req, res, next) => {
    const header = req.get('authorization') ?? '';
    const provided = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';
    const actual = digest(provided);
    // Both comparisons always run, so timing does not reveal which key matched.
    const isOwner = timingSafeEqual(actual, owner);
    const isAgent = agent !== null && timingSafeEqual(actual, agent);
    if (provided.length === 0 || (!isOwner && !isAgent)) {
      res.status(401).json({ message: 'Missing or invalid API key.', code: 'UNAUTHORIZED' });
      return;
    }
    res.locals.caller = isOwner ? 'owner' : 'agent';
    next();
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
