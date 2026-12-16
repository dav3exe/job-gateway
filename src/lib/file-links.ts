import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** Files a browser may show with a plain <img> or <audio> (which cannot send an Authorization header). */
export const FILE_KINDS = ['message-media', 'chat-picture', 'source-logo', 'application-capture'] as const;
export type FileKind = (typeof FILE_KINDS)[number];

export interface FileLink {
  kind: FileKind;
  id: string;
  /** Path on this gateway, query included: /api/files/<kind>/<id>?expires=...&signature=... */
  url: string;
  expiresAt: string;
}

const LIFETIME_MS = 60_000;

/**
 * Short-lived links to one file each, for the hosted dashboard. A link is an HMAC over the kind, the id and
 * the expiry, made with a key that lives only in this process, so links stop working after 60 seconds or
 * when the gateway restarts, and one link opens exactly one file. It carries no key or device secret.
 */
export class FileLinks {
  constructor(
    private readonly key: Buffer = randomBytes(32),
    private readonly now: () => number = Date.now,
  ) {}

  private signature(kind: FileKind, id: string, expires: number): Buffer {
    return createHmac('sha256', this.key).update(`${kind}\n${id}\n${String(expires)}`).digest();
  }

  sign(kind: FileKind, id: string): FileLink {
    const expires = Math.floor((this.now() + LIFETIME_MS) / 1000);
    const signature = this.signature(kind, id, expires).toString('hex');
    return {
      kind,
      id,
      url: `/api/files/${kind}/${encodeURIComponent(id)}?expires=${String(expires)}&signature=${signature}`,
      expiresAt: new Date(expires * 1000).toISOString(),
    };
  }

  /** True when the link was made here for this file and has not expired. */
  verify(kind: FileKind, id: string, expires: unknown, signature: unknown): boolean {
    if (typeof expires !== 'string' || !/^\d{1,12}$/.test(expires)) return false;
    if (typeof signature !== 'string' || !/^[0-9a-f]{64}$/.test(signature)) return false;
    const at = Number(expires);
    if (at * 1000 <= this.now()) return false;
    return timingSafeEqual(this.signature(kind, id, at), Buffer.from(signature, 'hex'));
  }
}
