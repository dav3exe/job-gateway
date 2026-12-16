import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import type { Logger } from 'pino';
import { notFound } from '../lib/errors.js';
import { mimeForExt, sniffImage } from '../lib/image-type.js';
import type { PrismaClient } from '../lib/prisma.js';

/** Where pictures come from: the chat's app, or the website itself. Null means none; a rejection means try later. */
export interface PictureSources {
  chatPicture(chat: { jid: string; altJid: string | null; type: string }): Promise<Buffer | null>;
  siteLogo(url: string): Promise<Buffer | null>;
}

export interface PictureOptions {
  /** The pictures folder (next to the media folder, git-ignored with the rest of data/). */
  dir: string;
  logger: Logger;
  /** Pause between two WhatsApp or Telegram requests, so a long list is not asked for at once. */
  gapMs?: number;
  /** WhatsApp picture links expire, so chats are asked again about daily; logos change rarely. */
  chatEveryMs?: number;
  logoEveryMs?: number;
  /** Most chats and sites asked in one run; the rest follow in the next. */
  perRun?: number;
}

const DAY_MS = 86_400_000;
/** A picture that could not be fetched is asked for again after this long, behind the others that are due. */
const RETRY_MS = 3_600_000;

export interface PictureFile {
  path: string;
  mimetype: string;
}

type Kind = 'chats' | 'sites';

/**
 * Keeps a small picture for every watched chat and a logo for every job website on this computer, refreshed
 * in the background (never while a page waits), and serves them to the owner. Unwatched chats keep none.
 */
export class PictureService {
  private running = false;
  private readonly gapMs: number;
  private readonly chatEveryMs: number;
  private readonly logoEveryMs: number;
  private readonly perRun: number;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly sources: PictureSources,
    private readonly options: PictureOptions,
  ) {
    this.gapMs = options.gapMs ?? 2000;
    this.chatEveryMs = options.chatEveryMs ?? DAY_MS;
    this.logoEveryMs = options.logoEveryMs ?? 7 * DAY_MS;
    this.perRun = options.perRun ?? 30;
  }

  private folder(kind: Kind): string {
    return resolve(this.options.dir, kind);
  }

  /** The saved file's absolute path; the stored name is always "<id>.<ext>", and this guards against anything else. */
  private fileOf(kind: Kind, name: string): string | null {
    const root = this.folder(kind);
    const path = resolve(root, name);
    return path.startsWith(root + sep) ? path : null;
  }

  async chatPicture(id: string): Promise<PictureFile> {
    const chat = await this.prisma.chat.findFirst({ where: { id, monitored: true }, select: { picturePath: true } });
    return this.served('chats', chat?.picturePath);
  }

  async siteLogo(id: string): Promise<PictureFile> {
    const source = await this.prisma.source.findUnique({ where: { id }, select: { logoPath: true } });
    return this.served('sites', source?.logoPath);
  }

  private served(kind: Kind, name: string | null | undefined): PictureFile {
    const ext = name?.split('.').pop();
    const mimetype = ext ? mimeForExt(ext) : null;
    const path = name ? this.fileOf(kind, name) : null;
    if (!path || !mimetype) throw notFound('Picture');
    return { path, mimetype };
  }

  /** One pass: refresh what is due, then remove pictures of chats no longer watched and files nothing points to. Safe to call often. */
  async refreshDue(now = new Date()): Promise<{ checked: number; failed: number }> {
    if (this.running) return { checked: 0, failed: 0 };
    this.running = true;
    try {
      await mkdir(this.folder('chats'), { recursive: true });
      await mkdir(this.folder('sites'), { recursive: true });
      const chats = await this.prisma.chat.findMany({
        where: { monitored: true, OR: [{ pictureCheckedAt: null }, { pictureCheckedAt: { lt: new Date(now.getTime() - this.chatEveryMs) } }] },
        orderBy: [{ pictureCheckedAt: { sort: 'asc', nulls: 'first' } }, { id: 'asc' }],
        take: this.perRun,
        select: { id: true, jid: true, altJid: true, type: true, picturePath: true },
      });
      const sites = await this.prisma.source.findMany({
        where: { OR: [{ logoCheckedAt: null }, { logoCheckedAt: { lt: new Date(now.getTime() - this.logoEveryMs) } }] },
        orderBy: [{ logoCheckedAt: { sort: 'asc', nulls: 'first' } }, { id: 'asc' }],
        take: this.perRun,
        select: { id: true, url: true, logoPath: true },
      });

      let checked = 0;
      let failed = 0;
      for (const [index, chat] of chats.entries()) {
        if (index > 0 && this.gapMs > 0) await new Promise((done) => setTimeout(done, this.gapMs));
        const ok = await this.refreshOne('chats', chat.id, chat.picturePath, () => this.sources.chatPicture(chat), async (data) => {
          await this.prisma.chat.updateMany({ where: { id: chat.id }, data: { pictureCheckedAt: now, ...this.columns('picture', data, now) } });
        });
        if (ok) checked += 1;
        else {
          failed += 1;
          // Its check time moves so it is due again in an hour: it keeps its saved picture, and chats that keep
          // failing (Telegram switched off, say) cannot take every place in the next runs.
          await this.prisma.chat.updateMany({ where: { id: chat.id }, data: { pictureCheckedAt: this.retryAt(now, this.chatEveryMs) } });
        }
      }
      for (const site of sites) {
        const ok = await this.refreshOne('sites', site.id, site.logoPath, () => this.sources.siteLogo(site.url), async (data) => {
          await this.prisma.source.updateMany({ where: { id: site.id }, data: { logoCheckedAt: now, ...this.columns('logo', data, now) } });
        });
        if (ok) checked += 1;
        else {
          failed += 1;
          await this.prisma.source.updateMany({ where: { id: site.id }, data: { logoCheckedAt: this.retryAt(now, this.logoEveryMs) } });
        }
      }
      await this.removeUnwatched();
      await this.removeOrphans();
      if (checked + failed > 0) this.options.logger.info({ checked, failed }, 'Chat pictures and site logos refreshed');
      return { checked, failed };
    } finally {
      this.running = false;
    }
  }

  /** A check time that makes an item due again RETRY_MS from now. */
  private retryAt(now: Date, everyMs: number): Date {
    return new Date(now.getTime() - everyMs + Math.min(RETRY_MS, everyMs));
  }

  /** The path and updated-time columns after a check: changed only when the saved picture changed. */
  private columns(prefix: 'picture' | 'logo', change: { name: string | null; changed: boolean }, now: Date) {
    if (!change.changed) return {};
    return prefix === 'picture' ? { picturePath: change.name, pictureUpdatedAt: now } : { logoPath: change.name, logoUpdatedAt: now };
  }

  /** Fetches, checks and saves one picture. Returns false when the source failed (it is asked again next run). */
  private async refreshOne(
    kind: Kind,
    id: string,
    current: string | null,
    fetch: () => Promise<Buffer | null>,
    save: (change: { name: string | null; changed: boolean }) => Promise<void>,
  ): Promise<boolean> {
    let data: Buffer | null;
    try {
      data = await fetch();
    } catch (error) {
      // Not logged with any address: WhatsApp's picture links are signed.
      this.options.logger.debug({ kind, id, reason: error instanceof Error ? error.name : 'unknown' }, 'Picture not fetched, will try again');
      return false;
    }
    const type = data ? sniffImage(data) : null;
    const name = data && type ? `${id}.${type.ext}` : null;
    const currentPath = current ? this.fileOf(kind, current) : null;
    const before = currentPath ? await readFile(currentPath).catch(() => null) : null;
    const changed = name !== current || (name !== null && data !== null && (before === null || !before.equals(data)));
    if (name && data && changed) {
      const path = this.fileOf(kind, name);
      if (!path) return false;
      // Written beside it, then swapped in: a request never reads a half-written picture, and a failed write
      // leaves the old one as it was.
      const temporary = `${path}.${randomBytes(6).toString('hex')}.tmp`;
      try {
        await writeFile(temporary, data);
        await rename(temporary, path);
      } catch (error) {
        await rm(temporary, { force: true });
        throw error;
      }
    }
    // The new name is recorded before the old file goes, so a failed update never points at a missing file.
    await save({ name, changed });
    if (currentPath && current !== name) await rm(currentPath, { force: true });
    return true;
  }

  private async removeUnwatched(): Promise<void> {
    const chats = await this.prisma.chat.findMany({ where: { monitored: false, picturePath: { not: null } }, select: { id: true, picturePath: true } });
    for (const chat of chats) {
      const path = chat.picturePath ? this.fileOf('chats', chat.picturePath) : null;
      if (path) await rm(path, { force: true });
      await this.prisma.chat.updateMany({ where: { id: chat.id }, data: { picturePath: null, pictureCheckedAt: null, pictureUpdatedAt: new Date() } });
    }
  }

  /** Files whose chat or site was removed. */
  private async removeOrphans(): Promise<void> {
    const [chats, sites] = await Promise.all([
      this.prisma.chat.findMany({ where: { picturePath: { not: null } }, select: { picturePath: true } }),
      this.prisma.source.findMany({ where: { logoPath: { not: null } }, select: { logoPath: true } }),
    ]);
    const keep: Record<Kind, Set<string>> = {
      chats: new Set(chats.flatMap((chat) => (chat.picturePath ? [chat.picturePath] : []))),
      sites: new Set(sites.flatMap((site) => (site.logoPath ? [site.logoPath] : []))),
    };
    for (const kind of ['chats', 'sites'] as const) {
      const files = await readdir(this.folder(kind)).catch(() => []);
      for (const file of files) {
        if (!keep[kind].has(file)) await rm(join(this.folder(kind), file), { force: true });
      }
    }
  }
}
